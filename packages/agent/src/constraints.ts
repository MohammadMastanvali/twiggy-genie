/** Constraints the USER stated, extracted deterministically so the model cannot forget or relax them. */
export interface Stated { budget?: number; maxEtaMinutes?: number; avoidAllergens: string[]; requireDiet?: "veg" | "jain" }

const ALLERGEN = "(peanuts?|tree[ _-]?nuts?|nuts?|dairy|milk|lactose|gluten|wheat|soya?|eggs?|shellfish|prawns?|sesame|fish)";
// A trigger can govern a list ("allergic to peanuts and soy"), so capture the whole list, then each name in it.
// Over-capturing only hides more dishes, which is the safe direction.
const LIST = `${ALLERGEN}(?:(?:\\s*(?:,|&|/|\\band\\b|\\bor\\b|\\bnor\\b))+\\s*${ALLERGEN})*`;
const AVOID = [
  new RegExp(`(?:\\bno|\\bwithout|allergic to|allergy to|\\bavoid)\\s+${LIST}\\b`, "gi"),
  new RegExp(`\\b${LIST}[- ](?:free|allergy|allergies)\\b`, "gi"),
];
const NAMES = new RegExp(`\\b${ALLERGEN}\\b`, "gi");

export function updateStated(prev: Stated, text: string): Stated {
  const next: Stated = { ...prev, avoidAllergens: [...prev.avoidAllergens] };
  const eta = /(?:\bin|within|under|less than)\s+(\d{1,3})\s*(?:min|mins|minutes)\b/i.exec(text);
  if (eta) next.maxEtaMinutes = Number(eta[1]);
  const budget = /(?:under|below|within|less than|max(?:imum)?(?: of)?|budget(?: is| of)?|up ?to)\s*(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+|\d{2,6})\b(?!\s*(?:min|mins|minutes)\b)/i.exec(text);
  if (budget) next.budget = Number(budget[1]!.replace(/,/g, ""));
  for (const re of AVOID) for (const list of text.matchAll(re)) for (const m of list[0].matchAll(NAMES)) {
    const a = m[0].toLowerCase().replace(/[ _-]/g, "");
    if (!next.avoidAllergens.includes(a)) next.avoidAllergens.push(a);
  }
  if (/\bjain\b/i.test(text)) next.requireDiet = "jain";
  // A bare "veg" often names one dish ("veg biryani"), so only statements about the person or meal restrict the session.
  else if (/(?<!non[- ]?)\bvegetarian\b|\bpure veg\b|\bi(?:'m| am) (?:a )?veg\b/i.test(text) && next.requireDiet !== "jain") next.requireDiet = "veg";
  return next;
}
