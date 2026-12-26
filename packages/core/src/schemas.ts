import { z } from "zod";

/** Per-request restrictions stated in conversation. They can only TIGHTEN the profile, never relax it. */
export const Restrictions = {
  avoidAllergens: z.array(z.string().trim().min(1).max(40)).max(20).optional().describe("Extra allergens to avoid for this request, on top of the profile."),
  requireDiet: z.enum(["veg", "jain"]).optional().describe("Stricter diet stated for this request."),
};

export const SearchRestaurantsInput = z.object({
  ...Restrictions,
  city: z.string().trim().min(1).max(80).optional().describe("City to search; defaults to the user's city."),
  cuisine: z.string().trim().min(1).max(60).optional(),
  query: z.string().trim().min(1).max(80).optional().describe("Free-text match on restaurant name."),
  dish: z.string().trim().min(1).max(80).optional().describe("Dish name; every word must appear, e.g. 'paneer biryani'."),
  minSpice: z.number().int().min(0).max(5).optional().describe("Only dishes at least this spicy (0-5)."),
  vegOnly: z.boolean().optional().describe("Only restaurants with vegetarian dishes."),
  jainFriendly: z.boolean().optional(),
  maxPrice: z.number().positive().optional().describe("Max price of a single dish in INR."),
  minRating: z.number().min(0).max(5).optional(),
  maxEtaMinutes: z.number().int().positive().optional().describe("Max delivery ETA (prep + travel)."),
  includeClosed: z.boolean().optional().default(false),
  limit: z.number().int().min(1).max(50).optional().default(10),
});
export type SearchRestaurantsInput = z.infer<typeof SearchRestaurantsInput>;

export const GetMenuInput = z.object({
  ...Restrictions,
  restaurantId: z.string().min(1).max(64),
  maxPrice: z.number().positive().optional(),
  minSpice: z.number().int().min(0).max(5).optional(),
  maxSpice: z.number().int().min(0).max(5).optional(),
  query: z.string().trim().min(1).max(80).optional(),
  includeUnsafe: z.boolean().optional().default(false).describe("Include dishes unsafe for this user (flagged). Default hides them."),
  limit: z.number().int().min(1).max(100).optional().default(40),
});
export type GetMenuInput = z.infer<typeof GetMenuInput>;

export const AddToCartInput = z.object({
  ...Restrictions,
  dishId: z.string().min(1).max(64),
  quantity: z.number().int().min(0).max(50).default(1),
  mode: z.enum(["add", "set"]).optional().default("add").describe("'add' increases quantity; 'set' sets it exactly (0 removes)."),
});
export type AddToCartInput = z.infer<typeof AddToCartInput>;

export const PreviewOrderInput = z.object({
  ...Restrictions,
  budget: z.number().positive().max(100000).optional().describe("Budget (INR) the user stated for this order; defaults to profile budget."),
  maxEtaMinutes: z.number().int().positive().optional().describe("Reject the preview if ETA exceeds this."),
});
export type PreviewOrderInput = z.infer<typeof PreviewOrderInput>;

export const PlaceOrderInput = z.object({
  confirmationId: z.string().min(1).max(200).optional(),
  approveOverBudget: z.boolean().optional().default(false).describe("Only true if the USER explicitly approved exceeding budget."),
  approveHighValue: z.boolean().optional().default(false).describe("Only true if the USER explicitly approved an order above INR 2000."),
});
export type PlaceOrderInput = z.infer<typeof PlaceOrderInput>;
