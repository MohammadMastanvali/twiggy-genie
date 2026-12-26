import type { NextFunction, Request, Response } from "express";
import type { User } from "@twiggy/database";
import { authenticateBearer } from "@twiggy/core";

declare module "express-serve-static-core" {
  interface Request { user?: User }
}
export { authenticateBearer };

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = await authenticateBearer(req.header("authorization"));
  if (!user) return res.status(401).json({ error: "unauthorized", message: "Missing or invalid bearer token." });
  req.user = user;
  next();
}
