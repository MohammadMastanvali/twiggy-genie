import { Router, type NextFunction, type Request, type Response } from "express";
import { prisma } from "@twiggy/database";
import { ProfileUpdate, evalDietToDiet } from "@twiggy/shared";
import { requireAuth } from "../auth/middleware.js";
import { publicUser } from "./dto.js";

export const profileRouter = Router();
const h = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };
profileRouter.use(requireAuth);

profileRouter.get("/profile", (req, res) => res.json(publicUser(req.user!)));

profileRouter.patch("/profile", h(async (req, res) => {
  const parsed = ProfileUpdate.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_error", issues: parsed.error.issues });
  const { diet, ...rest } = parsed.data;
  const user = await prisma.user.update({
    where: { id: req.user!.id }, // identity always from the token
    data: { ...rest, ...(diet ? { diet: evalDietToDiet[diet] } : {}) },
  });
  res.json(publicUser(user));
}));

// ---- Addresses (isolated per user) ----
profileRouter.get("/profile/addresses", h(async (req, res) => {
  res.json(await prisma.address.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: "desc" } }));
}));

profileRouter.post("/profile/addresses", h(async (req, res) => {
  const { label, line, city } = req.body ?? {};
  if ([label, line, city].some((v) => typeof v !== "string" || !v.trim() || v.length > 200))
    return res.status(400).json({ error: "validation_error", message: "label, line and city are required strings." });
  res.status(201).json(await prisma.address.create({ data: { userId: req.user!.id, label, line, city } }));
}));

profileRouter.delete("/profile/addresses/:id", h(async (req, res) => {
  const r = await prisma.address.deleteMany({ where: { id: req.params.id!, userId: req.user!.id } });
  if (r.count === 0) return res.status(404).json({ error: "not_found" });
  res.status(204).end();
}));
