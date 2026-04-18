import { CopilotClient, approveAll } from "@github/copilot-sdk";
import type { CopilotSession } from "@github/copilot-sdk";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const MAX_SESSIONS = 3;

function loadSystemPrompt(): string {
    const promptPath = resolve(process.cwd(), "system-prompt.md");
    if (existsSync(promptPath)) {
        const content = readFileSync(promptPath, "utf-8").trim();
        console.log(`[sessions] Loaded system prompt from ${promptPath} (${content.length} chars)`);
        return content;
    }
    console.warn(`[sessions] No system-prompt.md found at ${promptPath}, using empty prompt`);
    return "";
}

const systemPrompt = loadSystemPrompt();


interface ManagedSession {
    session: CopilotSession;
    model: string;
    lastActivity: number;
    askUserResolve: ((answer: string) => void) | null;
    isWaitingForUser: boolean;
    createdAt: number;
}

export class SessionManager {
    private sessions = new Map<string, ManagedSession>();
    private client: CopilotClient | null = null;
    private cleanupInterval: ReturnType<typeof setInterval> | null = null;

    async getClient(): Promise<CopilotClient> {
        if (!this.client) {
            await this.createClient();
        }
        return this.client!;
    }

    private async createClient(): Promise<void> {
        const githubToken = process.env.GITHUB_TOKEN;
        this.client = new CopilotClient({
            useStdio: true,
            logLevel: "warning",
            ...(githubToken ? { githubToken, useLoggedInUser: false } : {}),
        });
        await this.client.start();
        console.log("[sessions] CopilotClient started");
    }

    async resetClient(): Promise<void> {
        console.log("[sessions] Resetting CopilotClient...");
        // Destroy all sessions first
        for (const id of this.sessions.keys()) {
            this.sessions.delete(id);
        }
        if (this.client) {
            try { await this.client.stop(); } catch { /* ignore */ }
            this.client = null;
        }
        await this.createClient();
    }

    startCleanup(): void {
        this.cleanupInterval = setInterval(() => {
            const now = Date.now();
            for (const [id, managed] of this.sessions) {
                if (now - managed.lastActivity > SESSION_TIMEOUT_MS) {
                    console.log(`[sessions] Cleaning up timed-out session ${id}`);
                    this.destroySession(id).catch(console.error);
                }
            }
        }, 60_000);
    }

    stopCleanup(): void {
        if (this.cleanupInterval) clearInterval(this.cleanupInterval);
    }

    async getOrCreateSession(conversationId: string, model: string): Promise<ManagedSession> {
        const existing = this.sessions.get(conversationId);
        if (existing) {
            existing.lastActivity = Date.now();
            if (existing.model !== model) {
                await this.destroySession(conversationId);
            } else {
                return existing;
            }
        }

        // Enforce max sessions
        if (this.sessions.size >= MAX_SESSIONS) {
            let oldest: [string, ManagedSession] | null = null;
            for (const entry of this.sessions) {
                if (!oldest || entry[1].lastActivity < oldest[1].lastActivity) {
                    oldest = entry;
                }
            }
            if (oldest) {
                console.log(`[sessions] Evicting oldest session ${oldest[0]}`);
                await this.destroySession(oldest[0]);
            }
        }

        try {
            return await this.createNewSession(conversationId, model);
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            if (msg.includes("Connection is closed") || msg.includes("disposed")) {
                console.log("[sessions] Client connection dead, resetting...");
                await this.resetClient();
                return await this.createNewSession(conversationId, model);
            }
            throw err;
        }
    }

    private async createNewSession(conversationId: string, model: string): Promise<ManagedSession> {
        const client = await this.getClient();

        const managed: ManagedSession = {
            session: null as unknown as CopilotSession,
            model,
            lastActivity: Date.now(),
            askUserResolve: null,
            isWaitingForUser: false,
            createdAt: Date.now(),
        };

        const session = await client.createSession({
            model,
            streaming: true,
            systemMessage: systemPrompt ? {
                mode: "append",
                content: systemPrompt,
            } : undefined,
            mcpServers: {
                "chrome-devtools": {
                    command: "npx",
                    args: ["-y", "chrome-devtools-mcp@latest"],
                    tools: ["*"],
                },
                "sncf-tgvmax": {
                    command: "npx",
                    args: ["tsx", "src/index.ts"],
                    cwd: "/opt/sncf-tgvmax-mcp/mcp",
                    tools: ["*"],
                },
            },
            excludedTools: ["ask_user"],
            onPermissionRequest: approveAll,
            onUserInputRequest: async (request) => {
                managed.isWaitingForUser = true;
                const answer = await new Promise<string>((resolve) => {
                    managed.askUserResolve = resolve;
                });
                managed.isWaitingForUser = false;
                managed.askUserResolve = null;
                return { answer, wasFreeform: true };
            },
        });

        managed.session = session;
        this.sessions.set(conversationId, managed);
        console.log(`[sessions] Created session ${conversationId} with model ${model}`);
        return managed;
    }

    async destroySession(conversationId: string): Promise<void> {
        const managed = this.sessions.get(conversationId);
        if (managed) {
            if (managed.askUserResolve) {
                managed.askUserResolve("stop");
            }
            try {
                await managed.session.disconnect();
            } catch {
                // ignore
            }
            this.sessions.delete(conversationId);
            console.log(`[sessions] Destroyed session ${conversationId}`);
        }
    }

    getSession(conversationId: string): ManagedSession | undefined {
        return this.sessions.get(conversationId);
    }

    listSessions(): Array<{
        id: string;
        model: string;
        lastActivity: number;
        createdAt: number;
        isWaitingForUser: boolean;
    }> {
        return [...this.sessions.entries()].map(([id, m]) => ({
            id,
            model: m.model,
            lastActivity: m.lastActivity,
            createdAt: m.createdAt,
            isWaitingForUser: m.isWaitingForUser,
        }));
    }

    async shutdown(): Promise<void> {
        this.stopCleanup();
        for (const id of this.sessions.keys()) {
            await this.destroySession(id);
        }
        if (this.client) {
            await this.client.stop();
            this.client = null;
        }
    }
}
