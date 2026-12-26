// Dev/test helper: applies prisma/migrations/*/migration.sql with `pg` (no Prisma schema-engine needed).
// Production should use `prisma migrate deploy`. Usage: DATABASE_URL=... node scripts/apply-migrations.mjs [--reset]
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const dir = path.resolve("packages/database/prisma/migrations");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
if (process.argv.includes("--reset")) await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
for (const m of fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory()).sort()) {
  await client.query(fs.readFileSync(path.join(dir, m, "migration.sql"), "utf8"));
  console.log("applied", m);
}
await client.end();
