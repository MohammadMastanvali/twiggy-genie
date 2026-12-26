import { Router, type NextFunction, type Request, type Response } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { prisma } from "@twiggy/database";
import { EvalTokenRequest, LoginRequest, RegisterRequest, evalDietToDiet } from "@twiggy/shared";
import { signToken } from "./tokens.js";
import { requireAuth } from "./middleware.js";
import { publicUser } from "../profile/dto.js";

export const authRouter = Router();

/** Express 4 does not catch rejected promises; without this a DB error would crash the process. */
const h = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

authRouter.post("/auth/register", h(async (req, res) => {
  const parsed = RegisterRequest.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_error", issues: parsed.error.issues });
  const d = parsed.data;
  if (await prisma.user.findUnique({ where: { email: d.email } }))
    return res.status(409).json({ error: "email_taken", message: "An account with this email already exists." });
  const user = await prisma.user.create({
    data: {
      fullName: d.fullName,
      email: d.email,
      passwordHash: await bcrypt.hash(d.password, 12),
      city: d.city,
      deliveryAddress: d.deliveryAddress,
      diet: evalDietToDiet[d.diet],
      allergens: d.allergens,
      defaultBudget: d.defaultBudget,
    },
  });
  res.status(201).json({ token: signToken(user.id, user.tokenVersion), user: publicUser(user) });
}));

// Dummy hash so unknown-email and wrong-password take similar time.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

authRouter.post("/auth/login", h(async (req, res) => {
  const parsed = LoginRequest.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "validation_error", issues: parsed.error.issues });
  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  const ok = await bcrypt.compare(parsed.data.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) return res.status(401).json({ error: "invalid_credentials", message: "Incorrect email or password." });
  res.json({ token: signToken(user.id, user.tokenVersion), user: publicUser(user) });
}));

/** Secure logout: bumping tokenVersion invalidates every JWT issued so far. */
authRouter.post("/auth/logout", requireAuth, h(async (req, res) => {
  await prisma.user.update({ where: { id: req.user!.id }, data: { tokenVersion: { increment: 1 } } });
  res.status(204).end();
}));

/**
 * Challenge-mandated endpoint. Creates a FRESH, isolated user per call and
 * returns a bearer token that the MCP server accepts as-is.
 */
authRouter.post("/eval/token", h(async (req, res) => {
  const parsed = EvalTokenRequest.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "validation_error",
      message: "Expected { diet: 'veg'|'jain'|'eggetarian'|'nonveg', allergens: string[], city: string, budget?: number }",
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  const d = parsed.data;
  const id = crypto.randomUUID();
  const user = await prisma.user.create({
    data: {
      fullName: `Eval User ${id.slice(0, 8)}`,
      email: `eval-${id}@eval.twiggy.local`,
      passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 4), // unusable password
      city: d.city,
      diet: evalDietToDiet[d.diet],
      allergens: d.allergens,
      defaultBudget: d.budget,
      isEval: true,
    },
  });
  res.json({ token: signToken(user.id, user.tokenVersion) });
}));
