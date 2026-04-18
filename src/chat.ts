import type { FastifyRequest, FastifyReply } from "fastify";
import { v4 as uuidv4 } from "uuid";
import type { SessionManager } from "./sessions.js";
import { isToolHidden, formatToolComplete } from "./formatting.js";

interface ChatMessage {
    role: "system" | "user" | "assistant";
    content: string;
}

interface ChatCompletionRequest {
    model: string;
    messages: ChatMessage[];
    stream?: boolean;
}

const STOP_WORDS = new Set(["stop", "end", "terminate", "quit", "arrête", "fin"]);

function extractConversationId(messages: ChatMessage[]): string {
    const firstUser = messages.find((m) => m.role === "user");
    if (!firstUser) return "default";
    let hash = 0;
    const str = firstUser.content.slice(0, 200);
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
    }
    return `conv-${Math.abs(hash).toString(36)}`;
}

function sendSSE(reply: FastifyReply, data: unknown): void {
    reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
}

function makeChunk(id: string, model: string, content: string, finishReason: string | null = null): object {
    return {
        id,
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [{
            index: 0,
            delta: content ? { content } : {},
            finish_reason: finishReason,
        }],
    };
}

function startSSE(reply: FastifyReply): void {
    reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
    });
}

function endSSE(reply: FastifyReply, responseId: string, model: string): void {
    sendSSE(reply, makeChunk(responseId, model, "", "stop"));
    reply.raw.write("data: [DONE]\n\n");
    reply.raw.end();
}

function safeSendSSE(reply: FastifyReply, data: unknown): void {
    try {
        if (!reply.raw.writableEnded) {
            sendSSE(reply, data);
        }
    } catch {
        // Stream already closed — ignore
    }
}

function safeEndSSE(reply: FastifyReply, responseId: string, model: string): void {
    try {
        if (!reply.raw.writableEnded) {
            endSSE(reply, responseId, model);
        }
    } catch {
        // Stream already closed — ignore
    }
}

export function buildChatHandler(sessionManager: SessionManager) {
    return async function handleChat(
        request: FastifyRequest<{ Body: ChatCompletionRequest }>,
        reply: FastifyReply
    ): Promise<void> {
        const { model, messages, stream } = request.body;
        const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");

        if (!lastUserMsg) {
            reply.status(400).send({ error: "No user message found" });
            return;
        }

        const conversationId = extractConversationId(messages);
        const responseId = `chatcmpl-${uuidv4()}`;
        const userText = lastUserMsg.content;

        // Session termination
        if (STOP_WORDS.has(userText.toLowerCase().trim())) {
            const managed = sessionManager.getSession(conversationId);
            if (managed?.isWaitingForUser && managed.askUserResolve) {
                managed.askUserResolve("stop");
            }
            await sessionManager.destroySession(conversationId);
            return sendSimpleResponse(reply, responseId, model, "✅ Session terminée.", stream);
        }

        // Answer to ask_user
        const existing = sessionManager.getSession(conversationId);
        if (existing?.isWaitingForUser && existing.askUserResolve) {
            existing.lastActivity = Date.now();
            existing.askUserResolve(userText);
            return streamSession(existing, null, responseId, model, reply, stream ?? true);
        }

        // Normal new message
        const managed = await sessionManager.getOrCreateSession(conversationId, model);
        return streamSession(managed, userText, responseId, model, reply, stream ?? true);
    };
}

function sendSimpleResponse(
    reply: FastifyReply,
    responseId: string,
    model: string,
    content: string,
    stream?: boolean
): void {
    if (stream) {
        startSSE(reply);
        sendSSE(reply, makeChunk(responseId, model, content));
        endSSE(reply, responseId, model);
    } else {
        reply.send({
            id: responseId,
            object: "chat.completion",
            created: Math.floor(Date.now() / 1000),
            model,
            choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
        });
    }
}

type ManagedSession = NonNullable<ReturnType<SessionManager["getSession"]>>;

/**
 * Stream agent events (tool calls, deltas, ask_user) as SSE chunks.
 * If prompt is null, the session was already resumed via ask_user answer — just listen for continuation.
 */
async function streamSession(
    managed: ManagedSession,
    prompt: string | null,
    responseId: string,
    model: string,
    reply: FastifyReply,
    stream: boolean
): Promise<void> {
    if (!stream) {
        if (prompt) {
            const result = await managed.session.sendAndWait({ prompt }, 120_000);
            const content = result?.data?.content ?? "Pas de réponse de l'agent.";
            return sendSimpleResponse(reply, responseId, model, content, false);
        }
        const content = await waitForNextMessage(managed);
        return sendSimpleResponse(reply, responseId, model, content, false);
    }

    let sseStarted = false;
    const cleanup: Array<() => void> = [];

    try {
        startSSE(reply);
        sseStarted = true;

        const toolBuffer = new Map<string, { toolName: string; args: unknown }>();

        // Register event handlers BEFORE sending
        cleanup.push(managed.session.on("assistant.message_delta", (event) => {
            const delta = event.data.deltaContent;
            if (delta) safeSendSSE(reply, makeChunk(responseId, model, delta));
        }));

        cleanup.push(managed.session.on("tool.execution_start", (event) => {
            const { toolCallId, toolName } = event.data;
            toolBuffer.set(toolCallId, { toolName, args: event.data.arguments });
        }));

        cleanup.push(managed.session.on("tool.execution_complete", (event) => {
            const { toolCallId, result } = event.data;
            const info = toolBuffer.get(toolCallId);
            const toolName = info?.toolName ?? "unknown";
            const args = info?.args;
            toolBuffer.delete(toolCallId);

            if (isToolHidden(toolName)) return;

            const resultText = result?.content ?? (event.data.success ? "OK" : "Error");
            safeSendSSE(reply, makeChunk(responseId, model, formatToolComplete(toolName, args, resultText)));
        }));

        cleanup.push(managed.session.on("user_input.requested", (event) => {
            const { question, choices } = event.data;
            let text = `\n\n---\n❓ **${question}**\n`;
            if (choices?.length) {
                text += choices.map((c, i) => `${i + 1}. ${c}`).join("\n") + "\n";
            }
            safeSendSSE(reply, makeChunk(responseId, model, text));
        }));

        // Create the outcome promise (resolves when session becomes idle or waiting for user input)
        const outcomePromise = new Promise<"idle" | "waiting">((resolve) => {
            cleanup.push(managed.session.on("session.idle", () => {
                if (!managed.isWaitingForUser) resolve("idle");
            }));

            const interval = setInterval(() => {
                if (managed.isWaitingForUser) {
                    clearInterval(interval);
                    resolve("waiting");
                }
            }, 100);
            cleanup.push(() => clearInterval(interval));
        });

        // Send prompt AFTER handlers are registered (if this is a new message, not a continuation)
        if (prompt) {
            await managed.session.send({ prompt });
        }

        // Wait for the agent to finish or ask for user input
        const outcome = await outcomePromise;

        for (const unsub of cleanup) unsub();

        if (outcome === "waiting") {
            safeSendSSE(reply, makeChunk(responseId, model, "\n🔄 *Répondez ci-dessous pour continuer...*\n"));
        }

        endSSE(reply, responseId, model);
    } catch (err) {
        for (const unsub of cleanup) unsub();

        if (sseStarted) {
            // SSE headers already sent — send error as SSE chunk and close gracefully
            const errMsg = err instanceof Error ? err.message : String(err);
            console.error(`[chat] SSE stream error: ${errMsg}`);
            safeSendSSE(reply, makeChunk(responseId, model, `\n\n⚠️ Erreur: ${errMsg}`));
            safeEndSSE(reply, responseId, model);
        } else {
            // Headers not sent yet — safe to send normal error response
            throw err;
        }
    }
}

async function waitForNextMessage(managed: ManagedSession): Promise<string> {
    return new Promise<string>((resolve) => {
        const unsub = managed.session.on("assistant.message", (event) => {
            unsub();
            resolve(event.data.content);
        });
    });
}
