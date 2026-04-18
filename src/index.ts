import Fastify from "fastify";
import path from "path";
import { readFile, access } from "fs/promises";
import { lookup } from "mime-types";
import { SessionManager } from "./sessions.js";
import { buildChatHandler } from "./chat.js";
import { buildAgentStreamHandler, buildAgentAnswerHandler } from "./agent-stream.js";

const PORT = parseInt(process.env.PORT ?? "3002", 10);
const HOST = process.env.HOST ?? "0.0.0.0";

const FALLBACK_MODELS = [
    { id: "gpt-5-mini", name: "GPT-5 Mini" },
    { id: "gpt-4.1", name: "GPT-4.1" },
    { id: "gpt-4o", name: "GPT-4o" },
    { id: "claude-sonnet-4", name: "Claude Sonnet 4" },
    { id: "claude-3.5-sonnet", name: "Claude 3.5 Sonnet" },
    { id: "o3-mini", name: "o3-mini" },
];

const app = Fastify({ logger: true });
const sessionManager = new SessionManager();

// Prevent ERR_HTTP_HEADERS_SENT from crashing the process
app.setErrorHandler((error, _request, reply) => {
    if (reply.raw.headersSent || reply.raw.writableEnded) {
        // Headers already sent (e.g. SSE stream) — can't send error response, just log
        app.log.warn({ err: error }, "Error after headers sent, ignoring");
        if (!reply.raw.writableEnded) {
            reply.raw.end();
        }
        return;
    }
    reply.status(500).send({ error: error instanceof Error ? error.message : String(error) });
});

// OpenAI-compatible: list models (dynamic from SDK)
app.get("/v1/models", async () => {
    try {
        const client = await sessionManager.getClient();
        const models = await client.listModels();
        return {
            object: "list",
            data: models.map((m) => ({
                id: m.id,
                object: "model",
                created: 1700000000,
                owned_by: "github-copilot",
                name: m.name,
                billing_multiplier: m.billing?.multiplier ?? 1,
            })),
        };
    } catch {
        // Fallback to static list if client not ready
        return {
            object: "list",
            data: FALLBACK_MODELS.map((m) => ({
                id: m.id,
                object: "model",
                created: 1700000000,
                owned_by: "github-copilot",
            })),
        };
    }
});

// OpenAI-compatible: chat completions
app.post("/v1/chat/completions", buildChatHandler(sessionManager));

// Agent streaming: typed SSE events for Chainlit
app.post("/v1/agent/stream", buildAgentStreamHandler(sessionManager));
app.post("/v1/agent/answer", buildAgentAnswerHandler(sessionManager));

// Health check
app.get("/health", async () => ({ status: "ok", sessions: sessionManager.listSessions().length }));

// File serving: expose NAS files via HTTP (for image display in Chainlit)
const ALLOWED_ROOTS = ["/home/copilot-agent", "/mnt/images", "/tmp"];

app.get("/files/*", async (request, reply) => {
    const params = (request.params as { "*": string })["*"];
    const requestedPath = path.resolve("/", params);

    // Security: only serve from allowed directories, prevent traversal
    if (!ALLOWED_ROOTS.some((root) => requestedPath.startsWith(root + "/"))) {
        return reply.status(403).send({ error: "Access denied" });
    }

    try {
        await access(requestedPath);
        const data = await readFile(requestedPath);
        const mime = lookup(requestedPath) || "application/octet-stream";
        return reply.type(mime).send(data);
    } catch {
        return reply.status(404).send({ error: "File not found" });
    }
});

// Debug: list sessions  
app.get("/sessions", async () => sessionManager.listSessions());

// Destroy a specific session
app.delete("/sessions/:id", async (request) => {
    const { id } = request.params as { id: string };
    await sessionManager.destroySession(id);
    return { ok: true };
});

// Graceful shutdown
async function shutdown(): Promise<void> {
    console.log("[proxy] Shutting down...");
    await sessionManager.shutdown();
    await app.close();
    process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// Start
async function main(): Promise<void> {
    sessionManager.startCleanup();
    await app.listen({ port: PORT, host: HOST });
    console.log(`[proxy] Copilot Gateway listening on http://${HOST}:${PORT}`);
    console.log(`[proxy] Endpoints: /v1/chat/completions, /v1/models, /files/*, /health`);
}

main().catch((err) => {
    console.error("[proxy] Fatal:", err);
    process.exit(1);
});
