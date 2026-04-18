---
layout: default
title: Home
nav_order: 1
permalink: /
---

# copilot-gateway
{: .fs-9 }

Use GitHub Copilot from any chat UI.
{: .fs-6 .fw-300 }

An OpenAI-compatible gateway that bridges GitHub Copilot's agent mode — with full tool execution, MCP servers, and multi-turn conversations — to any frontend that speaks the OpenAI API.
{: .fs-5 .fw-300 }

[Get started]({% link getting-started.md %}){: .btn .btn-primary .fs-5 .mb-4 .mb-md-0 .mr-2 }
[View on GitHub](https://github.com/BastLast/copilot-gateway){: .btn .fs-5 .mb-4 .mb-md-0 }

---

## Why copilot-gateway?

GitHub Copilot is one of the most powerful AI assistants available. But it's locked inside VS Code and GitHub.com.

**copilot-gateway** unlocks it for any interface:

| Use case | How |
|:---------|:----|
| 📱 **Mobile access** | Chat with Copilot from your phone via Open WebUI's PWA |
| 🖥️ **NAS/Homelab assistant** | Deploy on your server, manage it through natural language |
| 🌐 **Any browser** | No IDE required — just a URL |
| 🔧 **Custom tools** | Connect any MCP server for extended capabilities |
| 🤝 **Shared access** | Let your household use Copilot through a shared web UI |

## Key features

- **Full OpenAI API compatibility** — Drop-in for any OpenAI-compatible frontend
- **All Copilot models** — Claude Sonnet 4, GPT-5 mini, o3-mini, GPT-4.1, and more
- **Server-side tool execution** — Shell, files, search — rendered as collapsible markdown
- **MCP server support** — Chrome DevTools, databases, APIs, smart home, anything
- **Interactive conversations** — Agent can ask questions, you reply in the chat
- **Inline images** — Agent can display images and files directly
- **Session management** — Auto-cleanup, timeouts, LRU eviction

## How it works

```
┌─────────────────┐         ┌──────────────────┐         ┌──────────────────┐
│  Any Chat UI     │  HTTP   │  copilot-gateway  │  stdio  │  GitHub Copilot   │
│  (Open WebUI,   │ ──────> │  (Fastify :3002)  │ ──────> │  Agent Mode       │
│   LobeChat, etc)│ <────── │                   │ <────── │  + Tools + MCP    │
│                  │   SSE   │                   │  events │                   │
└─────────────────┘         └──────────────────┘         └──────────────────┘
```

The gateway translates between the standard OpenAI Chat Completions API and GitHub Copilot's SDK event protocol. Tool calls run server-side and stream back as formatted markdown.

---

## Quick start

```bash
git clone https://github.com/BastLast/copilot-gateway.git
cd copilot-gateway
echo "GITHUB_TOKEN=gho_your_token" > .env
cp system-prompt.example.md system-prompt.md
docker compose up -d
```

Open **http://localhost:3004** — you're chatting with Copilot.

[Full setup guide →]({% link getting-started.md %})
