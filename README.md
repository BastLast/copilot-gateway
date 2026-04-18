<div align="center">

# copilot-gateway

**Use GitHub Copilot from any chat UI.**

An OpenAI-compatible gateway that bridges [GitHub Copilot](https://github.com/features/copilot)'s agent mode — with full tool execution, MCP servers, and multi-turn conversations — to any frontend that speaks the OpenAI API.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-green.svg)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](https://www.typescriptlang.org)
[![Copilot SDK](https://img.shields.io/badge/%40github%2Fcopilot--sdk-0.2.2-purple.svg)](https://www.npmjs.com/package/@github/copilot-sdk)

</div>

---

## The problem

GitHub Copilot is one of the most powerful AI coding assistants available. But it's locked inside VS Code and GitHub.com. What if you could use it:

- 📱 **From your phone** — via a mobile-friendly web UI
- 🖥️ **On your NAS/homelab** — as a personal AI sysadmin
- 🌐 **From any browser** — no IDE required
- 🔧 **With your own tools** — via MCP servers
- 🏠 **As a home assistant** — managing Docker, files, and infrastructure

**copilot-gateway** makes this possible by exposing Copilot's full agent capabilities through the standard OpenAI Chat Completions API.

## How it works

```mermaid
graph LR
    A["🌐 Any OpenAI-compatible UI<br/>(Open WebUI, LobeChat, etc.)"] -->|"/v1/chat/completions<br/>standard OpenAI API"| B["⚡ copilot-gateway<br/>(Fastify · port 3002)"]
    B -->|"JSON-RPC (stdio)<br/>@github/copilot-sdk"| C["🤖 GitHub Copilot<br/>Agent Mode"]
    C -->|"Tool execution events<br/>+ message deltas"| B
    B -->|"SSE stream<br/>+ formatted tool calls"| A
    
    C -.->|"🔧 Tools"| D["Shell · Files · Search<br/>MCP Servers"]
```

The gateway translates between two worlds:

| Frontend (any OpenAI client) | Backend (GitHub Copilot SDK) |
|:---:|:---:|
| `POST /v1/chat/completions` | `session.send({ prompt })` |
| SSE `text/event-stream` | Event-based streaming |
| Text content in chunks | Tool calls + message deltas |
| `GET /v1/models` | `client.listModels()` |

**Unlike typical LLM proxies**, copilot-gateway doesn't just forward text — it handles agent-mode features that Copilot provides natively: tool execution, file operations, shell commands, and MCP integrations. All of this happens server-side, and results are streamed back as beautifully formatted, collapsible markdown.

## Features

### 🔌 Full OpenAI API compatibility
Drop-in replacement for any OpenAI-compatible frontend. Works with Open WebUI, LobeChat, ChatBox, or your own apps.

### 🤖 All Copilot models
Access every model in your Copilot subscription: Claude Sonnet 4, GPT-5 mini, o3-mini, GPT-4.1, and more — dynamically fetched from the SDK.

### 🛠️ Server-side tool execution
Copilot's agent runs tools (shell, files, search) on the gateway host. Results appear as **collapsible `<details>` blocks** in the chat:

<details>
<summary>🖥️ bash: df -h</summary>

```
Filesystem      Size  Used Avail Use%
/dev/nvme0n1p2  116G   82G   29G  75%  /
/dev/sda1       3.6T  2.1T  1.4T  61%  /mnt/data
```

</details>

### 🔧 MCP server support
Connect any [Model Context Protocol](https://modelcontextprotocol.io) server. The default config includes Chrome DevTools MCP, but you can add anything — databases, APIs, smart home, etc.

### 💬 Interactive `ask_user` support
When Copilot needs clarification, it pauses and asks you directly in the chat. Your reply is routed back to the agent seamlessly.

### 📁 Inline file/image serving
The `/files/` endpoint serves local files over HTTP, enabling the agent to display images, logs, or any file directly in the chat with standard markdown.

### 🔐 Session management
Automatic session lifecycle: creation, timeout (30 min), cleanup, and LRU eviction. Max 3 concurrent sessions by default.

### 📝 Custom system prompts
Define your agent's personality, knowledge, and boundaries via a simple markdown file loaded at startup.

## Quick start

### Option 1: Docker Compose (recommended)

The fastest way to get copilot-gateway + Open WebUI running:

```bash
git clone https://github.com/BastLast/copilot-gateway.git
cd copilot-gateway

# Set your GitHub token
echo "GITHUB_TOKEN=gho_your_token_here" > .env

# Customize the agent's system prompt
cp system-prompt.example.md system-prompt.md
nano system-prompt.md

# Launch everything
docker compose up -d
```

Open **http://localhost:3004** — that's it. You're chatting with Copilot.

### Option 2: Standalone

```bash
git clone https://github.com/BastLast/copilot-gateway.git
cd copilot-gateway

pnpm install
pnpm build

# Set your token and start
export GITHUB_TOKEN=gho_your_token_here
pnpm start
```

The gateway is now running on `http://localhost:3002`. Point any OpenAI-compatible client at it.

### Option 3: systemd service

For a persistent deployment on a server:

```bash
# Build
pnpm install && pnpm build

# Create a system user
sudo useradd -r -m -s /bin/bash copilot-agent

# Copy files
sudo cp -r dist package.json pnpm-lock.yaml /home/copilot-agent/copilot-gateway/
cd /home/copilot-agent/copilot-gateway && sudo -u copilot-agent pnpm install --prod

# Create systemd unit (see docs/deployment.md for full example)
# Then:
sudo systemctl enable --now copilot-gateway
```

## Configuration

### Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `GITHUB_TOKEN` | *required* | GitHub OAuth token with `copilot` scope |
| `PORT` | `3002` | Gateway listen port |
| `HOST` | `0.0.0.0` | Listen address |

### Getting a GitHub token

You need a GitHub token with Copilot access. The easiest way:

```bash
# Install GitHub CLI (https://cli.github.com)
gh auth login
gh auth token  # Copy this token
```

Or create a token at [github.com/settings/tokens](https://github.com/settings/tokens) with the `copilot` scope.

### System prompt

Create `system-prompt.md` in the project root (or mount it via Docker). This file defines who your agent is, what it can do, and what it knows about.

See [`system-prompt.example.md`](system-prompt.example.md) for a full template. Example:

```markdown
You are a helpful assistant managing my home server.

## Environment
- OS: Ubuntu 24.04
- Docker: full access

## Rules
- Always confirm before deleting anything
- Show images using: ![alt](http://myserver:3002/files/path/to/image.jpg)
```

### MCP servers

MCP servers are configured in `src/sessions.ts`. The default config includes Chrome DevTools:

```typescript
mcpServers: {
    "chrome-devtools": {
        command: "npx",
        args: ["-y", "chrome-devtools-mcp@latest"],
        tools: ["*"],
    },
},
```

Add your own MCP servers here. Any server compatible with the MCP protocol works.

### File serving

The `/files/<path>` endpoint serves files from allowed directories for inline display. Edit `ALLOWED_ROOTS` in `src/index.ts`:

```typescript
const ALLOWED_ROOTS = ["/home/copilot-agent", "/mnt/images", "/tmp"];
```

Security: path traversal is prevented — only paths within allowed roots are served.

## API reference

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/v1/models` | `GET` | List available Copilot models (dynamic from SDK, with fallback) |
| `/v1/chat/completions` | `POST` | OpenAI-compatible chat completions with SSE streaming |
| `/files/*` | `GET` | Serve local files (images, logs, etc.) |
| `/health` | `GET` | Health check with active session count |
| `/sessions` | `GET` | List active sessions (debug) |
| `/sessions/:id` | `DELETE` | Destroy a specific session |

### Chat completions request

```json
{
  "model": "claude-sonnet-4",
  "stream": true,
  "messages": [
    { "role": "user", "content": "Show me disk usage" }
  ]
}
```

The response follows the standard [OpenAI streaming format](https://platform.openai.com/docs/api-reference/chat/create#chat-create-stream).

## Use cases

### 🏠 Home server / NAS management
Deploy on your NAS and manage it through natural language. Ask the AI to check disk space, restart containers, tail logs, or diagnose issues — all from your phone.

### 📱 Mobile Copilot
Open WebUI has a PWA mode. Install it on your phone's home screen for a native-feeling Copilot experience anywhere.

### 🔍 Infrastructure monitoring
Combine with MCP servers for Grafana, Prometheus, or your own APIs. The agent can query metrics, create dashboards, and investigate alerts.

### 🧪 Development assistant
Use Copilot's full agent capabilities (code search, file editing, shell commands) from a clean web interface instead of VS Code.

### 🤝 Shared access
Let your household or team use Copilot through a shared web UI, without everyone needing their own IDE setup.

## Architecture deep dive

### Tool call rendering

Standard OpenAI tool calls expect the client to execute tools. Copilot works differently — **tools run server-side**. The gateway converts tool execution events into readable, collapsible markdown:

1. **`tool.execution_start`** → Buffered (tool name + args stored)
2. **`tool.execution_complete`** → Emits a complete `<details>/<summary>` HTML block as a single SSE chunk

The entire `<details>` block must be in **one chunk** — splitting it across chunks causes HTML sanitizers (like Open WebUI's) to strip the tags.

Hidden tools (like `report_intent`) are filtered automatically.

### Session lifecycle

```
New message → Hash first user message → Get or create session
                                              ↓
                                        CopilotSession
                                        (model, systemPrompt, MCP)
                                              ↓
                                        Stream events → SSE
                                              ↓
                                        Idle? → End SSE
                                        ask_user? → Pause, wait for reply
                                              ↓
                                        30 min timeout → Auto-cleanup
                                        3 max sessions → LRU eviction
```

### Why Fastify?
Fastify was chosen for its raw HTTP stream support (needed for SSE), low overhead, and TypeScript-first design. The proxy needs to write SSE chunks directly to `reply.raw`, which Fastify handles elegantly.

## Project structure

```
copilot-gateway/
├── src/
│   ├── index.ts          # Fastify server, routes, file serving
│   ├── chat.ts           # OpenAI SSE translation, session streaming
│   ├── sessions.ts       # Copilot SDK client & session management
│   ├── formatting.ts     # Tool call → markdown formatting
│   └── agent-stream.ts   # Raw SDK event forwarding (typed SSE)
├── docker-compose.yml    # Gateway + Open WebUI stack
├── Dockerfile            # Multi-stage production build
├── system-prompt.example.md  # Template for agent configuration
└── docs/                 # Documentation (GitHub Pages)
```

## Roadmap

- [ ] Web-based configuration UI
- [ ] Multiple user support with auth
- [ ] Conversation history persistence
- [ ] Plugin system for custom tool formatters
- [ ] Built-in MCP server configuration via env vars

## Contributing

Contributions are welcome! Please open an issue first to discuss what you'd like to change.

```bash
# Dev mode with hot reload
pnpm dev

# Build
pnpm build

# Run
pnpm start
```

## License

[MIT](LICENSE)
