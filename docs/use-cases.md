---
layout: default
title: Use Cases
nav_order: 5
---

# Use Cases
{: .no_toc }

Inspiration for what you can build with copilot-gateway.
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## Home server / NAS management

Deploy copilot-gateway on your NAS or home server and manage it through natural language — from any device.

**What you can do:**
- "Check disk usage on all mounts"
- "Restart the Plex container"
- "Show me the last 50 lines of the Nginx error log"
- "Which Docker container is using the most memory?"
- "Pull the latest image for Home Assistant and restart it"

**Setup tips:**
- Give the agent user Docker group access (no sudo needed)
- List your Docker stacks and mount points in the system prompt
- Define clear rules about what requires confirmation (volume deletion, pruning)

---

## Mobile Copilot access

Open WebUI supports **Progressive Web App (PWA)** mode. Install it on your phone's home screen for a native-feeling experience.

**How:**
1. Deploy copilot-gateway + Open WebUI on your server
2. Open the UI URL on your phone's browser
3. Tap "Add to Home Screen" (iOS/Android)
4. You now have a Copilot app icon on your phone

**Access from anywhere:**
- Use a VPN (WireGuard, Tailscale) for secure remote access
- Or expose through a reverse proxy with authentication (Authelia, Authentik)

---

## Infrastructure monitoring

Combine copilot-gateway with MCP servers for deeper infrastructure access.

**Example MCP setups:**

| MCP Server | Capability |
|:-----------|:-----------|
| Chrome DevTools | Take screenshots, automate browsers |
| PostgreSQL/MariaDB | Query databases directly |
| Grafana (via API) | Check dashboards, query metrics |
| Prometheus | Run PromQL queries |
| Kubernetes | List pods, check logs, scale deployments |

**Example conversations:**
- "Query the last 24h of error logs from the app database"
- "Take a screenshot of the Grafana dashboard"
- "How many 500 errors did we have today?"

---

## Development assistant

Use Copilot's full agent capabilities from a clean web interface.

**What it can do:**
- Read and edit files on the server
- Run shell commands (git, npm, etc.)
- Search codebases with grep and semantic search
- Create and modify files
- Run tests and fix failures

**Ideal for:**
- Quick server-side code fixes without opening an IDE
- Running build/deploy scripts through conversation
- Code review and exploration from a mobile device

---

## Shared household access

Let your household or small team use Copilot through a shared web UI.

**Setup:**
- Deploy with Open WebUI (supports multiple conversations)
- Each person gets their own chat window
- Sessions are independent (max 3 concurrent by default)
- No individual GitHub accounts needed — shares one Copilot subscription

**Security notes:**
- Open WebUI can be configured with authentication (`WEBUI_AUTH=True`)
- The gateway has no auth by default — rely on network-level security or a reverse proxy
- Each session can execute tools on the host, so trust your users

---

## CI/CD companion

Use the gateway as an API endpoint for automated workflows.

**Example: automated code review**

```bash
curl -s http://localhost:3002/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d "{
    \"model\": \"claude-sonnet-4\",
    \"stream\": false,
    \"messages\": [{
      \"role\": \"user\",
      \"content\": \"Review this diff for security issues:\n$(git diff HEAD~1)\"
    }]
  }" | jq -r '.choices[0].message.content'
```

**Example: daily server report**

```bash
# cron: 0 9 * * *
curl -s http://localhost:3002/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-5-mini",
    "stream": false,
    "messages": [{"role": "user", "content": "Give me a quick health report: disk usage, Docker container status, any issues."}]
  }' | jq -r '.choices[0].message.content' | mail -s "Daily Server Report" you@email.com
```

---

## Custom chatbot backend

Use copilot-gateway as the AI backend for your own applications.

**Any language, any framework:**

```python
# Python with openai library
from openai import OpenAI

client = OpenAI(
    base_url="http://localhost:3002/v1",
    api_key="sk-dummy"
)

response = client.chat.completions.create(
    model="claude-sonnet-4",
    messages=[{"role": "user", "content": "Hello!"}],
    stream=True
)

for chunk in response:
    if chunk.choices[0].delta.content:
        print(chunk.choices[0].delta.content, end="")
```

```javascript
// JavaScript with fetch
const response = await fetch("http://localhost:3002/v1/chat/completions", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    model: "gpt-5-mini",
    stream: false,
    messages: [{ role: "user", content: "Hello!" }]
  })
});
const data = await response.json();
console.log(data.choices[0].message.content);
```

The standard OpenAI API means you can use **any** OpenAI client library in any language.
