import type { FastifyRequest, FastifyReply } from "fastify";
import type { SessionManager } from "./sessions.js";

interface AgentStreamRequest {
    model: string;
    prompt: string;
    conversationId: string;
}

function sendEvent(reply: FastifyReply, event: string, data: unknown): void {
    reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function buildAgentStreamHandler(sessionManager: SessionManager) {
    return async function handleAgentStream(
        request: FastifyRequest<{ Body: AgentStreamRequest }>,
        reply: FastifyReply
    ): Promise<void> {
        const { model, prompt, conversationId } = request.body;

        reply.raw.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
        });

        try {
            // Check if answering an ask_user
            const existing = sessionManager.getSession(conversationId);
            if (existing?.isWaitingForUser && existing.askUserResolve) {
                existing.lastActivity = Date.now();
                existing.askUserResolve(prompt);
                await streamEvents(existing, null, reply);
                return;
            }

            // Normal new message — try existing session first
            let managed = await sessionManager.getOrCreateSession(conversationId, model);
            try {
                await streamEvents(managed, prompt, reply);
            } catch (err: unknown) {
                // If the connection died, destroy and retry with a fresh session
                const msg = err instanceof Error ? err.message : String(err);
                if (msg.includes("Connection is closed") || msg.includes("disposed")) {
                    console.log(`[agent-stream] Dead session ${conversationId}, recreating...`);
                    await sessionManager.destroySession(conversationId);
                    managed = await sessionManager.getOrCreateSession(conversationId, model);
                    await streamEvents(managed, prompt, reply);
                } else {
                    throw err;
                }
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(`[agent-stream] Error:`, msg);
            try {
                sendEvent(reply, "error", { message: msg });
            } catch { /* stream may be closed */ }
        } finally {
            try { reply.raw.end(); } catch { /* already ended */ }
        }
    };
}

export function buildAgentAnswerHandler(sessionManager: SessionManager) {
    return async function handleAgentAnswer(
        request: FastifyRequest<{ Body: { conversationId: string; answer: string } }>,
        reply: FastifyReply
    ): Promise<void> {
        const { conversationId, answer } = request.body;
        const managed = sessionManager.getSession(conversationId);
        if (!managed?.isWaitingForUser || !managed.askUserResolve) {
            reply.status(404).send({ error: "No pending ask_user for this conversation" });
            return;
        }
        managed.lastActivity = Date.now();
        managed.askUserResolve(answer);
        reply.send({ ok: true });
    };
}

type ManagedSession = NonNullable<ReturnType<SessionManager["getSession"]>>;

async function streamEvents(
    managed: ManagedSession,
    prompt: string | null,
    reply: FastifyReply
): Promise<void> {
    const cleanup: Array<() => void> = [];

    try {
        // Forward ALL events from the SDK to the client
        // Use a single handler for both forwarding and outcome detection
        const outcomePromise = new Promise<"idle" | "waiting">((resolve) => {
            cleanup.push(managed.session.on((event) => {
                try {
                    console.log(`[sse] → ${event.type}`);
                    sendEvent(reply, event.type, event.data);
                } catch { /* stream closed */ }

                // Detect idle within the same handler to ensure proper ordering
                if (event.type === "session.idle" && !managed.isWaitingForUser) {
                    // Small delay to let any remaining queued events flush
                    setTimeout(() => resolve("idle"), 200);
                }
            }));

            const interval = setInterval(() => {
                if (managed.isWaitingForUser) {
                    clearInterval(interval);
                    resolve("waiting");
                }
            }, 100);
            cleanup.push(() => clearInterval(interval));
        });

        // Send prompt AFTER handlers + promise are set up
        if (prompt) {
            await managed.session.send({ prompt });
        }

        // Wait for the agent to finish or trigger ask_user
        const result = await outcomePromise;

        sendEvent(reply, result === "waiting" ? "waiting" : "idle", {});
    } finally {
        for (const unsub of cleanup) unsub();
    }
}
