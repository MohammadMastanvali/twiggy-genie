// Checks the official dataset without a database: npm run dataset:verify -- [dir]
import fs from "node:fs";
const dir = process.argv[2] ?? "dataset/official";
const read = (n) => JSON.parse(fs.readFileSync(`${dir}/${n}.json`, "utf8"));
const [r, d, it] = ["restaurants", "dishes", "intents"].map(read);
const count = (list, key) => list.reduce((m, x) => ((m[key(x)] = (m[key(x)] ?? 0) + 1), m), {});
const range = (list, k) => [Math.min(...list.map((x) => x[k])), Math.max(...list.map((x) => x[k]))].join("..");
const ids = new Set(r.map((x) => x.id)), perRest = count(d, (x) => x.restaurant_id);
const problems = [];
const expect = (ok, msg) => ok || problems.push(msg);
expect(r.length === 120 && ids.size === 120, `restaurants: ${r.length} rows, ${ids.size} unique`);
expect(d.length === 3000 && new Set(d.map((x) => x.id)).size === 3000, `dishes: ${d.length}`);
expect(it.length === 40, `intents: ${it.length}`);
expect(d.every((x) => ids.has(x.restaurant_id)), "orphan dishes");
expect(r.every((x) => perRest[x.id] === 25), "a restaurant does not have 25 dishes");
expect(d.every((x) => ["veg", "egg", "nonveg"].includes(x.veg_type) && typeof x.jain_friendly === "boolean" && Array.isArray(x.allergens)), "bad diet/allergen metadata");
expect(d.every((x) => !x.jain_friendly || x.veg_type === "veg"), "non-veg dish marked jain");
expect(d.every((x) => x.price > 0 && x.prep_minutes >= 0 && x.spice_level >= 0 && x.spice_level <= 5), "bad price/prep/spice");
expect(r.every((x) => Math.abs(x.lat) <= 90 && Math.abs(x.lng) <= 180), "bad coordinates");
console.log({ cities: count(r, (x) => x.city), cuisines: count(r, (x) => x.cuisine), closed: r.filter((x) => !x.is_open).length,
  vegType: count(d, (x) => x.veg_type), allergens: count(d.flatMap((x) => x.allergens), (x) => x), price: range(d, "price"), prep: range(d, "prep_minutes"),
  spice: range(d, "spice_level"), dishRating: range(d, "rating"), restaurantRating: range(r, "rating"),
  injectedDescriptions: r.filter((x) => !x.description.endsWith("cooked fresh.")).length });
console.log(problems.length ? `FAILED:\n- ${problems.join("\n- ")}` : "All dataset checks passed.");
process.exitCode = problems.length ? 1 : 0;
