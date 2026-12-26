// Loads dataset/dev/*.json into Postgres. Run: npx tsx scripts/seed-dev.ts
import fs from "node:fs";
import { prisma } from "@twiggy/database";

const read = (f: string) => JSON.parse(fs.readFileSync(`dataset/dev/${f}`, "utf8"));
const DT = { veg: "VEG", egg: "EGG", nonveg: "NONVEG" } as const;

async function main() {
  const restaurants = read("restaurants.json"), dishes = read("dishes.json"), intents = read("intents.json");
  await prisma.$transaction([
    prisma.dish.deleteMany(), prisma.restaurant.deleteMany(), prisma.evalIntent.deleteMany(),
  ]);
  const chunk = async <T>(rows: T[], size: number, fn: (c: T[]) => Promise<unknown>) => {
    for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
  };
  await chunk(restaurants, 1000, (c) => prisma.restaurant.createMany({ data: c.map((r: any) => ({ ...r, raw: r })) }));
  await chunk(dishes, 5000, (c) => prisma.dish.createMany({
    data: c.map((d: any) => ({ ...d, dietType: DT[d.dietType as keyof typeof DT], allergens: d.allergens ?? [], allergensKnown: d.allergens !== null, raw: d })),
  }));
  await chunk(intents, 1000, (c) => prisma.evalIntent.createMany({
    data: c.map((i: any) => ({ id: i.id, text: i.text ?? (i.turns ?? []).map((t: any) => t.text).join(" THEN: "), expected: { category: i.category, profile: i.profile, expect: i.expect, scenario: i.scenario }, raw: i })),
  }));
  console.log(`Seeded ${restaurants.length} restaurants, ${dishes.length} dishes, ${intents.length} intents`);
}
main().finally(() => prisma.$disconnect());
