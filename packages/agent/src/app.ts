import crypto from "node:crypto";
import express, { type Express, type Request, type Response } from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { confirmOrder, newSession, runTurn, type AgentEvent, type Deps, type Session } from "./agent.js";
import type { Provider } from "./llm.js";

const ChatBody = z.object({ sessionId: z.string().min(8).max(64), message: z.string().trim().min(1).max(1000) });
const ConfirmBody = z.object({ sessionId: z.string().min(8).max(64), approveOverBudget: z.boolean().default(false), approveHighValue: z.boolean().default(false) });
const TTL_MS = 60 * 60_000;

/** HTTP front end for Genie. Streams agent events as Server-Sent Events. */
export function createAgentApp(o: { provider: Provider; mcpUrl: string; apiUrl?: string; corsOrigins?: string[] }): Express {
  const app = express();
  app.set("trust proxy", 1);
  app.use(cors({ origin: o.corsOrigins ?? ["http://localhost:3000"] }));
  app.use(express.json({ limit: "20kb" }));
  app.get("/health", (_q, res) => res.json({ ok: true, provider: o.provider.name, model: o.provider.model }));
  app.use(["/chat", "/confirm"], rateLimit({ windowMs: 60_000, limit: Number(process.env.AGENT_RATE_LIMIT ?? 30), standardHeaders: true, legacyHeaders: false }));

  // In-memory sessions: one instance only. The key includes a hash of the bearer token, so users cannot reach each other's.
  const sessions = new Map<string, { s: Session; used: number; busy: boolean }>();

  async function stream(req: Request, res: Response, sessionId: string, work: (s: Session, deps: Deps) => Promise<void>) {
    const token = /^Bearer (.+)$/.exec(req.header("authorization") ?? "")?.[1];
    if (!token) return void res.status(401).json({ error: "unauthorized" });
    // Let the MCP server decide whether the token is genuine before spending any LLM budget.
    const probe = await fetch(o.mcpUrl, { method: "GET", headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
    if (!probe) return void res.status(502).json({ error: "mcp_unreachable" });
    if (probe.status === 401) return void res.status(401).json({ error: "unauthorized" });

    for (const [k, v] of sessions) if (Date.now() - v.used > TTL_MS) sessions.delete(k);
    const key = `${crypto.createHash("sha256").update(token).digest("hex")}:${sessionId}`;
    const entry = sessions.get(key) ?? { s: newSession(), used: 0, busy: false };
    sessions.set(key, entry);
    if (entry.busy) return void res.status(409).json({ error: "busy", message: "Genie is still working on your last message." });
    entry.busy = true; entry.used = Date.now();

    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
    const emit = (e: AgentEvent | { type: "error"; message: string }) => { if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(e)}\n\n`); };
    try { await work(entry.s, { provider: o.provider, mcpUrl: o.mcpUrl, apiUrl: o.apiUrl, token, emit }); }
    catch (e) { console.error("agent turn failed", e); emit({ type: "error", message: "Genie hit a problem reaching the model or the ordering service. Nothing was ordered without your approval." }); }
    finally { entry.busy = false; res.end(); }
  }

  app.post("/chat", (req, res) => {
    const b = ChatBody.safeParse(req.body);
    if (!b.success) return void res.status(400).json({ error: "validation_error" });
    void stream(req, res, b.data.sessionId, (s, deps) => runTurn(s, b.data.message, deps));
  });
  app.post("/confirm", (req, res) => {
    const b = ConfirmBody.safeParse(req.body);
    if (!b.success) return void res.status(400).json({ error: "validation_error" });
    void stream(req, res, b.data.sessionId, (s, deps) => confirmOrder(s, { overBudget: b.data.approveOverBudget, highValue: b.data.approveHighValue }, deps));
  });
  return app;
}
