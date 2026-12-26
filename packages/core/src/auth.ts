import jwt from "jsonwebtoken";
import { prisma, type User } from "@twiggy/database";

function secret(): string {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 32) throw new Error("JWT_SECRET must be set (>= 32 chars)");
  if (process.env.NODE_ENV === "production" && s.startsWith("change-me")) throw new Error("JWT_SECRET is still the example placeholder");
  return s;
}

/** Call at server start so a bad secret fails the deploy instead of the first request. */
export const assertAuthConfig = (): void => { secret(); };

export function signToken(userId: string, tokenVersion: number): string {
  return jwt.sign({ tv: tokenVersion }, secret(), {
    algorithm: "HS256", subject: userId, issuer: "twiggy-api", expiresIn: (process.env.JWT_EXPIRES_IN ?? "7d") as jwt.SignOptions["expiresIn"],
  });
}

/**
 * Resolves the caller from `Authorization: Bearer <jwt>` ONLY. Shared by the REST API and the MCP server so the
 * same token works on both. Tokens are revoked by bumping User.tokenVersion (logout).
 */
export async function authenticateBearer(header: string | undefined | null): Promise<User | null> {
  if (!header?.startsWith("Bearer ")) return null;
  try {
    const p = jwt.verify(header.slice(7).trim(), secret(), { issuer: "twiggy-api", algorithms: ["HS256"] });
    if (typeof p === "string" || !p.sub || typeof p.tv !== "number") return null;
    const user = await prisma.user.findUnique({ where: { id: p.sub } });
    return user && user.tokenVersion === p.tv ? user : null;
  } catch {
    return null;
  }
}
