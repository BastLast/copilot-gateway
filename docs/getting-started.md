---
layout: default
title: Getting Started
nav_order: 2
---

# Getting Started
{: .no_toc }

Get copilot-gateway running in under 5 minutes.
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## Prerequisites

- **GitHub Copilot subscription** (Individual, Business, or Enterprise)
- **GitHub token** with `copilot` scope
- **Node.js 22+** (for standalone) or **Docker** (for Docker Compose)

## Getting a GitHub token

### Via GitHub CLI (recommended)

```bash
# Install: https://cli.github.com
gh auth login
gh auth token
```

Copy the output — that's your token.

### Via GitHub.com

1. Go to [github.com/settings/tokens](https://github.com/settings/tokens)
2. Create a new token (classic) with the `copilot` scope
3. Copy the token

---

## Option 1: Docker Compose (recommended)

This is the fastest way to get a complete setup with the gateway + Open WebUI.

```bash
# Clone the repo
git clone https://github.com/BastLast/copilot-gateway.git
cd copilot-gateway

# Create your environment file
echo "GITHUB_TOKEN=gho_your_token_here" > .env

# Customize the agent's system prompt
cp system-prompt.example.md system-prompt.md
nano system-prompt.md  # Edit with your server details

# Start everything
docker compose up -d
```

This starts:
- **copilot-gateway** on port `3002`
- **Open WebUI** on port `3004` (no auth, pre-connected to the gateway)

Open [http://localhost:3004](http://localhost:3004) and start chatting.

### What's in the Docker Compose stack?

```yaml
services:
  proxy:         # copilot-gateway (Fastify, port 3002)
  open-webui:    # Open WebUI (port 3004, connected to proxy)
```

Open WebUI is configured to use the gateway as its OpenAI backend with a dummy API key (`sk-dummy`).

---

## Option 2: Standalone (Node.js)

Run the gateway directly with Node.js:

```bash
git clone https://github.com/BastLast/copilot-gateway.git
cd copilot-gateway

# Install dependencies
pnpm install

# Build TypeScript
pnpm build

# Create your system prompt
cp system-prompt.example.md system-prompt.md

# Run
export GITHUB_TOKEN=gho_your_token_here
pnpm start
```

The gateway listens on `http://localhost:3002`. Point any OpenAI-compatible client at it.

### Development mode

For development with hot reload:

```bash
pnpm dev
```

This uses `tsx` for direct TypeScript execution.

---

## Option 3: systemd service

For a production deployment on a Linux server:

### Create a dedicated user

```bash
sudo useradd -r -m -s /bin/bash copilot-agent
```

### Deploy the code

```bash
sudo mkdir -p /home/copilot-agent/copilot-gateway
sudo cp -r dist package.json pnpm-lock.yaml /home/copilot-agent/copilot-gateway/
cd /home/copilot-agent/copilot-gateway
sudo -u copilot-agent pnpm install --prod
```

### Create the systemd unit

```ini
# /etc/systemd/system/copilot-gateway.service
[Unit]
Description=Copilot Gateway
After=network.target

[Service]
Type=simple
User=copilot-agent
WorkingDirectory=/home/copilot-agent/copilot-gateway
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=5
Environment=GITHUB_TOKEN=gho_your_token_here
Environment=PORT=3002

[Install]
WantedBy=multi-user.target
```

### Start the service

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now copilot-gateway
sudo systemctl status copilot-gateway
```

---

## Verify it works

Once the gateway is running, test it:

```bash
# List available models
curl http://localhost:3002/v1/models | jq

# Health check
curl http://localhost:3002/health

# Send a test message (streaming)
curl -N http://localhost:3002/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-5-mini",
    "stream": true,
    "messages": [{"role": "user", "content": "Hello! What can you do?"}]
  }'
```

---

## Connecting a frontend

### Open WebUI

If using Docker Compose, it's already connected. For a standalone Open WebUI instance:

1. Go to **Settings → Connections**
2. Add a new OpenAI connection:
   - **URL**: `http://your-server:3002/v1`
   - **API Key**: `sk-dummy` (any value works)
3. Save and select a model from the dropdown

### Any OpenAI-compatible client

Set the base URL to `http://your-server:3002/v1` and use any API key (it's ignored — authentication is via the `GITHUB_TOKEN` environment variable).

---

## Next steps

- [Configuration]({% link configuration.md %}) — Customize models, MCP servers, file serving, and more
- [Architecture]({% link architecture.md %}) — Understand how the gateway works under the hood
- [Use Cases]({% link use-cases.md %}) — Inspiration for what you can build
