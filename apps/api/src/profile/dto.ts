import type { User } from "@twiggy/database";

/** Never expose passwordHash / tokenVersion. */
export function publicUser(u: User) {
  return {
    id: u.id,
    fullName: u.fullName,
    email: u.email,
    city: u.city,
    deliveryAddress: u.deliveryAddress,
    diet: u.diet,
    allergens: u.allergens,
    defaultBudget: u.defaultBudget,
    createdAt: u.createdAt,
  };
}
