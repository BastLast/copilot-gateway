---
layout: default
title: Architecture
nav_order: 4
---

# Architecture
{: .no_toc }

How copilot-gateway bridges GitHub Copilot to the OpenAI API.
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## Overview

copilot-gateway is a **protocol translator** that sits between any OpenAI-compatible frontend and GitHub Copilot's SDK.

```
┌─────────────────────┐
│  Frontend            │
│  (Open WebUI, etc.)  │
│                      │
│  Speaks: OpenAI API  │
└──────────┬──────────┘
           │ HTTP POST /v1/chat/completions
           │ Response: SSE stream
           ▼
┌─────────────────────┐
│  copilot-gateway     │
│  (Fastify :3002)     │
│                      │
│  Translates:         │
│  OpenAI ↔ Copilot    │
│  Formats tool calls  │
│  Manages sessions    │
└──────────┬──────────┘
           │ JSON-RPC over stdio
           │ @github/copilot-sdk
           ▼
┌─────────────────────┐
│  GitHub Copilot      │
│  Agent Mode          │
│                      │
│  Executes tools      │
│  Streams responses   │
│  Calls MCP servers   │
└─────────────────────┘
```

## Request lifecycle

### 1. Incoming request

A frontend sends a standard OpenAI Chat Completions request:

```json
{
  "model": "claude-sonnet-4",
  "stream": true,
  "messages": [
    { "role": "system", "content": "..." },
    { "role": "user", "content": "Show me disk usage" }
  ]
}
```

### 2. Session resolution

The gateway hashes the first user message to create a stable conversation ID. This ID maps to a Copilot SDK session:

- **New conversation** → Create a new `CopilotSession` with the requested model
- **Existing conversation** → Reuse the session (multi-turn)
- **Model changed** → Destroy old session, create new one
- **Session limit reached** → Evict the least recently used session

### 3. Agent execution

The user's message is sent to the Copilot SDK session. The agent processes it and may:

- **Generate text** → Streamed as `assistant.message_delta` events
- **Execute tools** → `tool.execution_start` / `tool.execution_complete` events
- **Ask the user** → `user_input.requested` event
- **Finish** → `session.idle` event

### 4. Event translation

Each SDK event is translated to an SSE chunk in OpenAI format:

| SDK Event | SSE Output |
|:----------|:-----------|
| `assistant.message_delta` | Text chunk (standard content) |
| `tool.execution_start` | *(buffered — nothing emitted)* |
| `tool.execution_complete` | Complete `<details>` HTML block |
| `user_input.requested` | Question text + visual indicator |
| `session.idle` | `finish_reason: "stop"` |

### 5. SSE response

The frontend receives a standard OpenAI SSE stream:

```
data: {"id":"chatcmpl-xxx","choices":[{"delta":{"content":"Checking..."}}]}

data: {"id":"chatcmpl-xxx","choices":[{"delta":{"content":"\n\n<details>..."}}]}

data: {"id":"chatcmpl-xxx","choices":[{"delta":{"content":"Your disk is 75% full."}}]}

data: {"id":"chatcmpl-xxx","choices":[{"delta":{},"finish_reason":"stop"}]}

data: [DONE]
```

---

## Tool call rendering

This is the most unique aspect of copilot-gateway.

### The problem

Standard OpenAI tool calls expect the **client** to execute tools. But Copilot executes tools **server-side** — the client never sees raw tool call objects, only the results.

### The solution

The gateway intercepts tool execution events and converts them to **formatted markdown** that gets streamed as regular text content.

```
tool.execution_start  →  Buffer { toolName, args }
                         (emit nothing)

tool.execution_complete →  Emit complete <details> block:

<details>
<summary>🖥️ bash: df -h</summary>

```
Filesystem  Size  Used  Avail
/dev/sda1   4TB   2.1T  1.4T
```

</details>
```

### Why one chunk?

The entire `<details>` block **must** be in a single SSE chunk. If split across multiple chunks, HTML sanitizers (like Open WebUI's DOMPurify) strip the tags because they see malformed HTML at each chunk boundary.

This was discovered through trial and error:

| Approach | Result |
|:---------|:-------|
| Split: `<details>` in chunk 1, `</details>` in chunk 2 | ❌ Tags stripped |
| Blockquotes `>` | ❌ Decorative quotation marks in CSS |
| `---` separator + bold header | ❌ Parallel tools interleave headers/results |
| **Complete `<details>` in one chunk** | ✅ Works perfectly |

### Hidden tools

Some tools produce noise without user value (like `report_intent`). These are filtered in `formatting.ts`:

```typescript
const HIDDEN_TOOLS = new Set(["report_intent"]);
```

---

## Session management

### Session model

```typescript
interface ManagedSession {
  session: CopilotSession;      // SDK session handle
  model: string;                // Selected model
  lastActivity: number;         // Timestamp for timeout
  askUserResolve: Function;     // Resolver for ask_user flow
  isWaitingForUser: boolean;    // True when agent asked a question
  createdAt: number;            // For debug/listing
}
```

### Lifecycle

```
                    ┌─── Max 3 sessions ───┐
                    │                       │
New message ──► Hash conversation ID ──► Session exists?
                                            │
                              ┌─── Yes ─────┴──── No ───┐
                              ▼                          ▼
                        Reuse session              Create new
                        Update lastActivity        (evict LRU if needed)
                              │                          │
                              └──────────┬───────────────┘
                                         ▼
                                   Stream events
                                         │
                              ┌──── Outcome ─────┐
                              ▼                   ▼
                          session.idle      user_input.requested
                          End SSE          Send question, pause
                                               │
                                          User replies
                                               │
                                          Resume stream
```

### Timeout & cleanup

A background interval runs every 60 seconds and destroys sessions inactive for more than 30 minutes. The cleanup also runs at process shutdown (SIGINT/SIGTERM).

### ask_user flow

When the agent triggers `ask_user`:

1. The SDK session calls `onUserInputRequest`
2. This creates a `Promise` and stores its `resolve` function
3. `isWaitingForUser` is set to `true`
4. The current SSE stream ends with a visual prompt
5. The user's next message triggers the resolve
6. A new SSE stream starts for the agent's continuation

---

## File architecture

```
src/
├── index.ts          # HTTP server setup, routes, file serving
│                     # - GET /v1/models (dynamic model list)
│                     # - POST /v1/chat/completions (main endpoint)
│                     # - GET /files/* (static file serving)
│                     # - GET /health, /sessions (debug)
│
├── chat.ts           # OpenAI-compatible SSE streaming
│                     # - Translates SDK events → SSE chunks
│                     # - Handles session routing & ask_user
│                     # - Stop word detection for session termination
│
├── sessions.ts       # Copilot SDK session lifecycle
│                     # - Client creation & reconnection
│                     # - Session pool with LRU eviction
│                     # - System prompt loading
│                     # - MCP server configuration
│                     # - ask_user promise management
│
├── formatting.ts     # Tool call → markdown rendering
│                     # - Icon mapping per tool type
│                     # - <details>/<summary> block generation
│                     # - Path shortening, result truncation
│                     # - Hidden tool filtering
│
└── agent-stream.ts   # Raw SDK event forwarding
                      # - Typed SSE events (for advanced clients)
                      # - Not used by OpenAI-compatible frontends
```

---

## Security considerations

### Authentication

- The gateway authenticates to GitHub Copilot via `GITHUB_TOKEN`
- Incoming requests are **not authenticated** — the gateway is designed for trusted networks (home, VPN)
- For public deployments, put it behind a reverse proxy with auth (nginx, Caddy, Traefik)

### File serving

- Path traversal is prevented: all paths are `resolve()`d and checked against `ALLOWED_ROOTS`
- Only files within explicitly allowed directories are served
- MIME types are detected from extensions — no execution of served files

### Tool execution

- The Copilot SDK runs tools as the process user (or Docker container user)
- `approveAll` is used for permission requests — the agent can execute any tool
- For production, consider implementing a permission callback that restricts dangerous operations
