import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { config } from "./config.js";
import { authRouter } from "./auth/routes.js";
import { profileRouter } from "./profile/routes.js";
import { commerceRouter } from "./commerce/routes.js";
import { ZodError } from "zod";
import { AppError } from "@twiggy/core";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins, credentials: false }));
  app.use(express.json({ limit: "100kb" }));

  app.get("/health", (_req, res) => res.json({ ok: true }));

  // Credential endpoints only: a blanket limiter would throttle cart and order-tracking traffic.
  const limit = Number(process.env.AUTH_RATE_LIMIT ?? 60);
  app.use(["/api/auth", "/api/eval/token"], rateLimit({ windowMs: 60_000, limit, standardHeaders: true, legacyHeaders: false }));
  app.use("/api", authRouter);
  app.use("/api", profileRouter);
  app.use("/api", commerceRouter);

  // JSON error handler (no stack traces to clients)
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if ((err as { type?: string }).type === "entity.parse.failed") return res.status(400).json({ error: "invalid_json" });
    if ((err as { code?: string }).code === "P2002") return res.status(409).json({ error: "conflict", message: "That record already exists." });
    if (err instanceof AppError) return res.status(err.status).json(err.toJSON());
    if (err instanceof ZodError) return res.status(400).json({ error: "validation_error", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
    console.error(err);
    res.status(500).json({ error: "internal_error" });
  });
  return app;
}
