/**
 * Deterministic, conservative dish-safety rules.
 * These run in backend code (cart add, preview, place) — never in a prompt.
 *
 * Principle: UNKNOWN IS UNSAFE. A dish is allowed for a restricted user only
 * if the data affirmatively says so.
 */
import type { Diet } from "./schemas.js";

export type DishDietType = "veg" | "egg" | "nonveg";

export interface SafetyDish {
  dietType: DishDietType | null;        // null = unknown
  jainFriendly: boolean | null;         // null = unknown
  allergens: string[] | null;           // null = allergen data missing
}

export interface SafetyProfile {
  diet: Diet;
  allergens: string[];
}

export interface SafetyResult {
  allowed: boolean;
  reasons: string[];
}

/** Synonym groups so "groundnut" is treated as "peanut", etc. */
const ALLERGEN_GROUPS: string[][] = [
  ["peanut", "groundnut", "arachis"],
  ["treenut", "nut", "cashew", "almond", "walnut", "pistachio", "hazelnut"],
  ["dairy", "milk", "lactose", "paneer", "cheese", "butter", "ghee", "cream"],
  ["gluten", "wheat"],
  ["soy", "soya"],
  ["egg"],
  ["shellfish", "prawn", "shrimp", "crab", "lobster"],
  ["fish"],
  ["sesame", "til"],
  ["mustard"],
];

export function normalizeAllergen(raw: string): string {
  let s = raw.trim().toLowerCase().replace(/[^a-z\s]/g, "").replace(/\s+/g, "");
  if (s.endsWith("ies")) s = s.slice(0, -3) + "y";
  else if (s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1);
  return s;
}

function groupOf(norm: string): string[] {
  return ALLERGEN_GROUPS.find((g) => g.includes(norm)) ?? [norm];
}

/** True if the dish's listed allergens intersect the user's allergen (with synonyms). */
export function allergenConflicts(dishAllergens: string[], userAllergens: string[]): string[] {
  const dish = new Set(dishAllergens.map(normalizeAllergen));
  const hits: string[] = [];
  for (const ua of userAllergens) {
    const norm = normalizeAllergen(ua);
    // A bare "nut" allergy is ambiguous, so it conservatively covers peanuts as well as tree nuts.
    const group = norm === "nut" ? [...groupOf("nut"), ...groupOf("peanut")] : groupOf(norm);
    if (group.some((g) => dish.has(g))) hits.push(ua);
  }
  return hits;
}

export function evaluateDishSafety(dish: SafetyDish, profile: SafetyProfile): SafetyResult {
  const reasons: string[] = [];

  // ---- Allergens ----
  if (profile.allergens.length > 0) {
    if (dish.allergens === null) {
      reasons.push("Allergen information is missing for this dish, so it cannot be verified as safe.");
    } else {
      const hits = allergenConflicts(dish.allergens, profile.allergens);
      if (hits.length) reasons.push(`Contains allergen(s) you avoid: ${hits.join(", ")}.`);
    }
  }

  // ---- Diet ----
  switch (profile.diet) {
    case "VEGETARIAN":
      if (dish.dietType === null) reasons.push("Dietary classification unknown; cannot verify vegetarian.");
      else if (dish.dietType !== "veg") reasons.push("Dish is not vegetarian.");
      break;
    case "EGGETARIAN":
      if (dish.dietType === null) reasons.push("Dietary classification unknown; cannot verify eggetarian.");
      else if (dish.dietType === "nonveg") reasons.push("Dish contains meat or seafood.");
      break;
    case "JAIN":
      if (dish.dietType === null || dish.jainFriendly === null)
        reasons.push("Jain compatibility is unknown; requires verification.");
      else {
        if (dish.dietType !== "veg") reasons.push("Dish is not vegetarian (required for Jain diet).");
        if (!dish.jainFriendly) reasons.push("Dish is not marked Jain-friendly (onion/garlic/root vegetables).");
      }
      break;
    case "NON_VEGETARIAN":
      break;
  }

  return { allowed: reasons.length === 0, reasons };
}
