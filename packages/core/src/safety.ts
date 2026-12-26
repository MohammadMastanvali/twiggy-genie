import type { Dish, Restaurant, User } from "@twiggy/database";
import { evaluateDishSafety, type SafetyResult } from "@twiggy/shared";

/** The single place a DB dish becomes a safety verdict. Unknown (null/unflagged) data stays unknown => unsafe. */
export function dishSafety(dish: Pick<Dish, "dietType" | "jainFriendly" | "allergens" | "allergensKnown">, user: Pick<User, "diet" | "allergens">): SafetyResult {
  return evaluateDishSafety(
    {
      dietType: dish.dietType ? (dish.dietType.toLowerCase() as "veg" | "egg" | "nonveg") : null,
      jainFriendly: dish.jainFriendly,
      allergens: dish.allergensKnown ? dish.allergens : null,
    },
    { diet: user.diet, allergens: user.allergens },
  );
}

export type DishWithRestaurant = Dish & { restaurant: Restaurant };

export function withRestrictions<U extends Pick<User, "diet" | "allergens">>(user: U, r: { avoidAllergens?: string[]; requireDiet?: "veg" | "jain" }): U {
  const diet = r.requireDiet === "jain" || user.diet === "JAIN" ? "JAIN" : r.requireDiet === "veg" ? "VEGETARIAN" : user.diet;
  return { ...user, diet, allergens: [...new Set([...user.allergens, ...(r.avoidAllergens ?? [])])] };
}
