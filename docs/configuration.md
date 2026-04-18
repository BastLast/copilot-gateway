---
layout: default
title: Configuration
nav_order: 3
---

# Configuration
{: .no_toc }

Everything you need to customize copilot-gateway for your setup.
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## Environment variables

| Variable | Default | Description |
|:---------|:--------|:------------|
| `GITHUB_TOKEN` | *required* | GitHub OAuth token with `copilot` scope |
| `PORT` | `3002` | Gateway listen port |
| `HOST` | `0.0.0.0` | Listen address |

Set these in a `.env` file or pass them directly:

```bash
GITHUB_TOKEN=gho_xxx PORT=3002 node dist/index.js
```

With Docker Compose, put them in `.env` at the project root.

---

## System prompt

The file `system-prompt.md` in the project root defines your agent's personality, knowledge, and boundaries. It's loaded once at startup and injected as the system message for every conversation.

### Creating your prompt

```bash
cp system-prompt.example.md system-prompt.md
```

### What to include

A good system prompt tells the agent:

1. **Who it is** — "You are a helpful assistant managing my home server"
2. **What it can access** — OS, Docker, mounts, services
3. **What it must not do** — Delete volumes, modify secrets, etc.
4. **How to display files** — Image URL format for your setup
5. **Infrastructure knowledge** — Docker stacks, mount points, cron jobs

### Example

```markdown
You are a helpful assistant managing a home NAS. Always respond in English.

## Environment
- OS: Ubuntu 24.04 LTS
- User: `copilot-agent` (docker group, no sudo)
- Hostname: mynas.local

## Rules
- You CAN: list, start, stop, restart containers; view logs; check disk/RAM
- You MUST confirm before: deleting volumes, pruning images, modifying .env files
- Display images using: ![alt](http://mynas.local:3002/files/path/to/image.jpg)

## Docker Stacks
| Stack | Ports | Description |
|-------|-------|-------------|
| Plex | 32400 | Media server |
| Home Assistant | 8123 | Smart home |
| Grafana | 3000 | Monitoring |

## Storage
| Mount | Size | Purpose |
|-------|------|---------|
| /mnt/data | 4 TB | Main storage |
| /mnt/media | 8 TB | Media files |
```

### Docker mount

When using Docker Compose, the system prompt is mounted read-only:

```yaml
volumes:
  - ./system-prompt.md:/app/system-prompt.md:ro
```

---

## MCP servers

[Model Context Protocol](https://modelcontextprotocol.io) (MCP) servers extend the agent's capabilities. Configure them in `src/sessions.ts`:

```typescript
mcpServers: {
    "chrome-devtools": {
        command: "npx",
        args: ["-y", "chrome-devtools-mcp@latest"],
        tools: ["*"],
    },
    // Add more servers here:
    "my-database": {
        command: "npx",
        args: ["-y", "my-database-mcp"],
        tools: ["query", "describe_table"],
    },
},
```

### Popular MCP servers

| Server | Use case |
|:-------|:---------|
| `chrome-devtools-mcp` | Browser automation, screenshots |
| `@modelcontextprotocol/server-filesystem` | Extended file operations |
| `@modelcontextprotocol/server-github` | GitHub API access |
| `@modelcontextprotocol/server-postgres` | PostgreSQL queries |
| `@modelcontextprotocol/server-slack` | Slack messaging |

{: .note }
MCP servers run as child processes on the gateway host. Ensure they have appropriate permissions.

---

## File serving

The `/files/<path>` endpoint serves local files over HTTP, enabling the agent to display images, logs, and documents directly in the chat.

### Allowed directories

Edit `ALLOWED_ROOTS` in `src/index.ts`:

```typescript
const ALLOWED_ROOTS = ["/home/copilot-agent", "/mnt/images", "/tmp"];
```

Only files within these directories can be served. Path traversal attacks are prevented.

### Using in the system prompt

Tell the agent how to reference files:

```markdown
Display images using: ![description](http://myserver:3002/files/path/to/file.jpg)
```

### MIME types

Files are served with correct MIME types detected from the file extension. Supported types include images (JPEG, PNG, GIF, WebP, SVG), documents (PDF, HTML), text files, and more.

---

## Session management

Sessions are managed automatically with sensible defaults:

| Parameter | Value | Location |
|:----------|:------|:---------|
| Session timeout | 30 minutes | `src/sessions.ts` (`SESSION_TIMEOUT_MS`) |
| Max concurrent sessions | 3 | `src/sessions.ts` (`MAX_SESSIONS`) |
| Cleanup interval | 60 seconds | `src/sessions.ts` (`startCleanup`) |

### How sessions work

1. Each conversation gets a unique session ID (hashed from the first user message)
2. Sessions persist across messages in the same conversation
3. When max sessions is reached, the least recently used session is evicted
4. Inactive sessions are cleaned up after the timeout
5. Sending "stop", "end", "terminate", "quit", or "arrête" destroys the session

### Monitoring sessions

```bash
# List active sessions
curl http://localhost:3002/sessions | jq

# Destroy a specific session
curl -X DELETE http://localhost:3002/sessions/conv-abc123
```

---

## Tool call formatting

Tool calls are rendered as collapsible HTML `<details>` blocks in the chat. You can customize the appearance:

### Tool icons

Edit `TOOL_ICONS` in `src/formatting.ts`:

```typescript
const TOOL_ICONS: Record<string, string> = {
    read_file: "📖",
    edit_file: "✏️",
    bash: "🖥️",
    grep_search: "🔍",
    // MCP tools automatically get 🔧
};
```

### Hidden tools

Some tools are noisy and unhelpful in the chat. Hide them:

```typescript
const HIDDEN_TOOLS = new Set(["report_intent"]);
```

### Result truncation

Tool results longer than 800 characters are truncated. Adjust `maxLen` in `formatToolComplete`:

```typescript
const maxLen = 800; // characters
```

---

## Excluded tools

By default, the `ask_user` tool is excluded from the Copilot SDK (the gateway handles user interaction via the chat):

```typescript
excludedTools: ["ask_user"],
```

Add other tool names here if you want to prevent the agent from using specific tools.
