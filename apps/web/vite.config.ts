import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the browser talks to one origin; Vite forwards to the two services.
const proxy = {
  "/api": { target: process.env.API_PROXY ?? "http://localhost:4000" },
  "/agent": { target: process.env.AGENT_PROXY ?? "http://localhost:4100", rewrite: (p: string) => p.replace(/^\/agent/, "") },
};
export default defineConfig({ plugins: [react()], server: { port: 3000, proxy }, preview: { port: 3000, proxy } });
