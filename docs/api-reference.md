---
layout: default
title: API Reference
nav_order: 6
---

# API Reference
{: .no_toc }

Complete reference for all copilot-gateway HTTP endpoints.
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## Endpoints overview

| Endpoint | Method | Auth | Description |
|:---------|:-------|:-----|:------------|
| `/v1/models` | GET | None | List available models |
| `/v1/chat/completions` | POST | None | Chat completions (streaming or sync) |
| `/files/*` | GET | None | Serve local files |
| `/health` | GET | None | Health check |
| `/sessions` | GET | None | List active sessions |
| `/sessions/:id` | DELETE | None | Destroy a session |

---

## `GET /v1/models`

Returns the list of available Copilot models, compatible with the [OpenAI Models API](https://platform.openai.com/docs/api-reference/models/list).

### Response

```json
{
  "object": "list",
  "data": [
    {
      "id": "gpt-5-mini",
      "object": "model",
      "created": 1700000000,
      "owned_by": "github-copilot",
      "name": "GPT-5 Mini",
      "billing_multiplier": 1
    },
    {
      "id": "claude-sonnet-4",
      "object": "model",
      "created": 1700000000,
      "owned_by": "github-copilot",
      "name": "Claude Sonnet 4",
      "billing_multiplier": 1
    }
  ]
}
```

Models are fetched dynamically from the Copilot SDK. If the SDK client isn't ready, a static fallback list is returned.

---

## `POST /v1/chat/completions`

The main endpoint. Compatible with the [OpenAI Chat Completions API](https://platform.openai.com/docs/api-reference/chat/create).

### Request body

| Field | Type | Required | Description |
|:------|:-----|:---------|:------------|
| `model` | string | Yes | Model ID (e.g., `claude-sonnet-4`, `gpt-5-mini`) |
| `messages` | array | Yes | Array of message objects |
| `stream` | boolean | No | Enable SSE streaming (default: `true`) |

#### Message object

| Field | Type | Description |
|:------|:-----|:------------|
| `role` | string | `system`, `user`, or `assistant` |
| `content` | string | Message text |

### Streaming response (SSE)

When `stream: true` (default), the response is a `text/event-stream`:

```
data: {"id":"chatcmpl-xxx","object":"chat.completion.chunk","created":1234,"model":"claude-sonnet-4","choices":[{"index":0,"delta":{"content":"Hello"},"finish_reason":null}]}

data: {"id":"chatcmpl-xxx","object":"chat.completion.chunk","created":1234,"model":"claude-sonnet-4","choices":[{"index":0,"delta":{"content":" there!"},"finish_reason":null}]}

data: {"id":"chatcmpl-xxx","object":"chat.completion.chunk","created":1234,"model":"claude-sonnet-4","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

data: [DONE]
```

### Non-streaming response

When `stream: false`:

```json
{
  "id": "chatcmpl-xxx",
  "object": "chat.completion",
  "created": 1234567890,
  "model": "claude-sonnet-4",
  "choices": [
    {
      "index": 0,
      "message": {
        "role": "assistant",
        "content": "The response text..."
      },
      "finish_reason": "stop"
    }
  ]
}
```

### Tool calls in the stream

When the agent executes tools, they appear as HTML content in the text stream:

```
data: {"choices":[{"delta":{"content":"\n\n<details>\n<summary>🖥️ bash: df -h</summary>\n\n```\nFilesystem  Size  Used\n/dev/sda1   4TB   2.1T\n```\n\n</details>\n\n"}}]}
```

This renders as a collapsible section in frontends that support HTML in markdown.

### ask_user in the stream

When the agent needs user input:

```
data: {"choices":[{"delta":{"content":"\n\n---\n❓ **Which file do you want to edit?**\n"}}]}
```

The stream ends. The user's next message is routed as the answer.

### Session termination

Sending any of these words as the user message terminates the session:
`stop`, `end`, `terminate`, `quit`, `arrête`, `fin`

---

## `GET /files/*`

Serves local files from allowed directories. Used for inline images and file display in the chat.

### Example

```
GET /files/home/copilot-agent/screenshots/dashboard.png
```

Returns the file with the appropriate MIME type.

### Security

- Only files within `ALLOWED_ROOTS` directories are served
- Path traversal is prevented via `path.resolve()` + prefix check
- Returns `403` for paths outside allowed roots
- Returns `404` for non-existent files

---

## `GET /health`

Health check endpoint.

### Response

```json
{
  "status": "ok",
  "sessions": 2
}
```

---

## `GET /sessions`

Lists all active sessions. Useful for debugging.

### Response

```json
[
  {
    "id": "conv-abc123",
    "model": "claude-sonnet-4",
    "lastActivity": 1700000000000,
    "createdAt": 1699999000000,
    "isWaitingForUser": false
  }
]
```

---

## `DELETE /sessions/:id`

Destroys a specific session, freeing resources.

### Response

```json
{ "ok": true }
```
