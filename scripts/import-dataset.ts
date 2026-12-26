/**
 * Imports the official Twiggy Genie dataset. Dataset ids are preserved.
 *   npm run dataset:import -- [dir=dataset/official] [--csv]
 * --csv reads restaurants.csv + dishes.csv (intents are JSON only). Replaces the catalogue; users/orders are kept.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { prisma } from "@twiggy/database";

const args = process.argv.slice(2);
const csv = args.includes("--csv");
const dir = args.find((a) => !a.startsWith("--")) ?? "dataset/official";

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[""]];
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!, row = rows[rows.length - 1]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { row[row.length - 1] += '"'; i++; }
      else if (c === '"') quoted = false;
      else row[row.length - 1] += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push("");
    else if (c === "\n") rows.push([""]);
    else row[row.length - 1] += c;
  }
  const [head, ...body] = rows.filter((r) => r.length > 1);
  return body.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i] ?? ""])));
}

// z.coerce.boolean() would turn the string "false" into true, so booleans are parsed explicitly.
const bool = z.union([z.boolean(), z.string().toLowerCase().pipe(z.enum(["true", "false"])).transform((v) => v === "true")]);
const num = z.coerce.number().finite();
const Restaurant = z.object({
  id: z.string().min(1), name: z.string().min(1), city: z.string().min(1), cuisine: z.string().min(1), description: z.string(),
  lat: num, lng: num, rating: num, open_hours: z.string(), is_open: bool, price_band: num,
});
const Dish = z.object({
  id: z.string().min(1), restaurant_id: z.string().min(1), name: z.string().min(1), veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: bool, spice_level: num.int().min(0).max(5),
  // A missing allergen field means "unknown" (unsafe for allergic users); an empty list means "none".
  allergens: z.union([z.array(z.string()), z.string().transform((s) => s.split(";").map((x) => x.trim()).filter(Boolean))]).optional(),
  price: num.positive(), prep_minutes: num.int().min(0), rating: num,
});

const load = (name: string): unknown[] => {
  const file = path.join(dir, `${name}.${csv && name !== "intents" ? "csv" : "json"}`);
  if (!fs.existsSync(file)) throw new Error(`Missing ${file}. Put the official dataset in ${dir}/.`);
  const text = fs.readFileSync(file, "utf8");
  return file.endsWith(".csv") ? parseCsv(text) : JSON.parse(text);
};

async function main() {
  const restaurants = z.array(Restaurant).parse(load("restaurants"));
  const dishes = z.array(Dish).parse(load("dishes"));
  const intents = load("intents") as Array<{ id: number | string; text: string; profile: unknown; expect: unknown }>;
  const ids = new Set(restaurants.map((r) => r.id));
  const orphan = dishes.find((d) => !ids.has(d.restaurant_id));
  if (orphan) throw new Error(`Dish ${orphan.id} references unknown restaurant ${orphan.restaurant_id}`);
  const minPrep = new Map<string, number>();
  for (const d of dishes) minPrep.set(d.restaurant_id, Math.min(minPrep.get(d.restaurant_id) ?? Infinity, d.prep_minutes));
  const cuisine = new Map(restaurants.map((r) => [r.id, r.cuisine]));
  const DT = { veg: "VEG", egg: "EGG", nonveg: "NONVEG" } as const;

  await prisma.$transaction([
    prisma.dish.deleteMany(), prisma.restaurant.deleteMany(), prisma.evalIntent.deleteMany(),
    prisma.restaurant.createMany({
      data: restaurants.map((r) => ({
        id: r.id, name: r.name, city: r.city, cuisines: [r.cuisine], description: r.description, lat: r.lat, lng: r.lng,
        rating: r.rating, isOpen: r.is_open, prepMinutes: minPrep.get(r.id) ?? 20, raw: r,
      })),
    }),
    prisma.dish.createMany({
      data: dishes.map((d) => ({
        id: d.id, restaurantId: d.restaurant_id, name: d.name, price: d.price, cuisine: cuisine.get(d.restaurant_id),
        dietType: DT[d.veg_type], jainFriendly: d.jain_friendly, spiceLevel: d.spice_level, prepMinutes: d.prep_minutes,
        allergens: d.allergens ?? [], allergensKnown: d.allergens !== undefined, ingredients: [],
        raw: { ...d, allergens: d.allergens ?? null },
      })),
    }),
    prisma.evalIntent.createMany({ data: intents.map((i) => ({ id: String(i.id), text: i.text, expected: { profile: i.profile, expect: i.expect } as object, raw: i as object })) }),
  ]);
  console.log(`Imported ${restaurants.length} restaurants (${restaurants.filter((r) => !r.is_open).length} closed), ${dishes.length} dishes, ${intents.length} intents from ${dir} (${csv ? "CSV" : "JSON"}).`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
