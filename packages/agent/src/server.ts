import { createAgentApp } from "./app.js";
import { providerFromEnv } from "./llm.js";
import { offlinePlanner } from "./offline.js";

const configured = providerFromEnv();
if (!configured && process.env.LLM_PROVIDER !== "offline") throw new Error("Set LLM_PROVIDER to openai, groq or gemini (or 'offline' for the rule-based demo planner).");
const provider = configured ?? offlinePlanner();
const port = Number(process.env.AGENT_PORT ?? process.env.PORT ?? 4100);
createAgentApp({
  provider, mcpUrl: process.env.MCP_URL ?? "http://localhost:5000/mcp",
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:3000").split(",").map((s) => s.trim()),
}).listen(port, () => console.log(`Genie agent on :${port} using ${provider.name}/${provider.model}`));
