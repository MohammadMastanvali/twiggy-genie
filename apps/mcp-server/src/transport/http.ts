import express, { type Express } from "express";
import cors from "cors";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { authenticateBearer } from "@twiggy/core";
import { registerTools } from "../tools/index.js";

const rpcError = (res: express.Response, status: number, code: number, message: string) =>
  res.status(status).json({ jsonrpc: "2.0", error: { code, message }, id: null });

/**
 * Stateless Streamable HTTP: every request is authenticated, gets its OWN McpServer + transport bound to that
 * user, and is torn down afterwards. No session state => safe behind load balancers / restarts, and a user's
 * identity can never leak to another request.
 */
export function createMcpApp(): Express {
  const app = express();
  app.set("trust proxy", 1);
  app.use(cors({ origin: true, exposedHeaders: ["Mcp-Session-Id"], allowedHeaders: ["Content-Type", "Authorization", "Mcp-Session-Id", "Mcp-Protocol-Version", "Accept"] }));
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (_req, res) => res.json({ ok: true, service: "twiggy-mcp" }));

  app.all("/mcp", async (req, res) => {
    if (req.method === "OPTIONS") return res.status(204).end();
    const user = await authenticateBearer(req.header("authorization"));
    if (!user) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="twiggy-mcp"');
      return rpcError(res, 401, -32001, "Unauthorized: missing or invalid bearer token.");
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST, OPTIONS");
      return rpcError(res, 405, -32000, "Method not allowed. This server is stateless: use POST /mcp.");
    }
    const server = new McpServer({ name: "twiggy-genie", version: "0.1.0" });
    registerTools(server, user);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { void transport.close(); void server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error("mcp request failed", e);
      if (!res.headersSent) rpcError(res, 500, -32603, "Internal server error");
    }
  });
  return app;
}
