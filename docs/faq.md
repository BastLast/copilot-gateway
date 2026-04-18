---
layout: default
title: FAQ
nav_order: 7
---

# FAQ
{: .no_toc }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## General

### What is copilot-gateway?

It's a lightweight server that translates GitHub Copilot's proprietary agent protocol into the standard OpenAI Chat Completions API. This lets you use Copilot from any OpenAI-compatible chat interface.

### Do I need a GitHub Copilot subscription?

Yes. copilot-gateway uses the `@github/copilot-sdk` which requires an active Copilot subscription (Individual, Business, or Enterprise).

### Which models are available?

All models in your Copilot subscription. Typically: Claude Sonnet 4, GPT-5 mini, o3-mini, GPT-4.1, GPT-4o, Claude 3.5 Sonnet, and more. The list is fetched dynamically from the SDK.

### Is this an official GitHub project?

No. This is an independent open-source project. It uses the official `@github/copilot-sdk` npm package.

---

## Setup & Deployment

### How do I get a GitHub token?

The easiest way:

```bash
gh auth login
gh auth token
```

Or create one at [github.com/settings/tokens](https://github.com/settings/tokens) with the `copilot` scope.

### Can I use this with Ollama or other local models?

No. copilot-gateway is specifically a bridge to GitHub Copilot. For local models, use Open WebUI directly with Ollama.

### Can I run multiple instances?

You can, but each instance needs its own `GITHUB_TOKEN`. A single instance supports multiple concurrent sessions (default: 3).

### What happens when the token expires?

The gateway will fail to create new sessions. You'll see errors in the logs. Generate a new token and restart the service.

---

## Compatibility

### Which frontends work?

Any frontend that supports the OpenAI Chat Completions API:

| Frontend | Status | Notes |
|:---------|:-------|:------|
| Open WebUI | ✅ Fully tested | Collapsible tool calls, images, PWA |
| LobeChat | ✅ Should work | Standard OpenAI client |
| ChatBox | ✅ Should work | Standard OpenAI client |
| BetterChatGPT | ✅ Should work | Standard OpenAI client |
| Python `openai` lib | ✅ Tested | Streaming and sync |
| Any OpenAI SDK | ✅ Should work | Standard protocol |

### Do tool calls work in all frontends?

Tool calls are rendered as HTML `<details>` blocks inside the text content. They display best in frontends that render HTML in markdown (like Open WebUI). In plain-text clients, you'll see the raw HTML tags.

### Does function calling / tool use work?

The gateway doesn't expose OpenAI-style function calling to the frontend. Tools are executed **server-side** by the Copilot SDK, and results are streamed as formatted text. The frontend never sees tool call objects.

---

## Security

### Is the API authenticated?

No. copilot-gateway is designed for **trusted networks** (home LAN, VPN). For public-facing deployments, put it behind a reverse proxy with authentication.

### Can the agent execute arbitrary commands?

Yes. The Copilot SDK agent can run shell commands, edit files, and use any configured MCP tools — **as the process user**. Use appropriate OS-level permissions to limit what the agent can do:

- Run as a dedicated user with limited permissions
- Use Docker to isolate the agent's environment
- Configure `ALLOWED_ROOTS` to restrict file serving

### Should I worry about prompt injection?

As with any AI agent that can execute tools, prompt injection is a concern. The system prompt defines boundaries, but a clever prompt could potentially bypass those instructions. For sensitive deployments:

- Run the agent in a sandboxed environment (Docker, VM)
- Limit the agent user's system permissions
- Review tool execution logs regularly

---

## Troubleshooting

### The agent isn't responding

1. Check the gateway logs: `docker logs copilot-proxy` or `journalctl -u copilot-gateway`
2. Verify your token: `curl http://localhost:3002/v1/models`
3. Check session health: `curl http://localhost:3002/health`

### Tool calls aren't collapsible

Make sure your frontend supports HTML in markdown. Open WebUI works. Some frontends strip HTML tags.

### Sessions aren't persisting across messages

The gateway uses a hash of the first user message as the conversation ID. If your frontend sends different system messages or message formats between requests, the hash may differ. Check with `curl http://localhost:3002/sessions`.

### "Connection is closed" errors

The Copilot SDK connection may drop after extended inactivity. The gateway auto-reconnects — this is handled transparently. If it persists, restart the service.

### MCP servers failing

MCP servers run as child processes. Check that:

1. The command is available (e.g., `npx` is installed)
2. The MCP package exists on npm
3. The gateway process has network access (for `npx` to download packages)
