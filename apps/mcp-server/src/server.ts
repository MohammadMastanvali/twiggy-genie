import { assertAuthConfig } from "@twiggy/core";
import { createMcpApp } from "./transport/http.js";

assertAuthConfig();
const port = Number(process.env.MCP_PORT ?? process.env.PORT ?? 5000);
createMcpApp().listen(port, () => console.log(`Twiggy MCP server listening on :${port} (POST /mcp)`));
