import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

declare global { var __prisma: PrismaClient | undefined }

function make(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

/** Lazily created so importing this module never requires a DB at import time. */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_t, prop) {
    globalThis.__prisma ??= make();
    return (globalThis.__prisma as unknown as Record<string | symbol, unknown>)[prop];
  },
});

export * from "@prisma/client";
