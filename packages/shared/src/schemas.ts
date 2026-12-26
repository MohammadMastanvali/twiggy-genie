import { z } from "zod";

/** Diet values accepted by the public eval endpoint. */
export const EvalDiet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export type EvalDiet = z.infer<typeof EvalDiet>;

/** Internal diet representation (matches the Prisma enum). */
export type Diet = "VEGETARIAN" | "JAIN" | "EGGETARIAN" | "NON_VEGETARIAN";

export const evalDietToDiet: Record<EvalDiet, Diet> = {
  veg: "VEGETARIAN",
  jain: "JAIN",
  eggetarian: "EGGETARIAN",
  nonveg: "NON_VEGETARIAN",
};

export const EvalTokenRequest = z.object({
  diet: EvalDiet,
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  city: z.string().trim().min(1).max(80),
  budget: z.number().positive().max(100000).optional(), // most official intent profiles carry no budget
});
export type EvalTokenRequest = z.infer<typeof EvalTokenRequest>;

export const RegisterRequest = z.object({
  fullName: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(128),
  city: z.string().trim().min(1).max(80),
  deliveryAddress: z.string().trim().max(300).optional(),
  diet: EvalDiet.default("veg"),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  defaultBudget: z.number().positive().max(100000).optional(),
});

export const LoginRequest = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(128),
});

export const ProfileUpdate = z
  .object({
    fullName: z.string().trim().min(1).max(100),
    city: z.string().trim().min(1).max(80),
    deliveryAddress: z.string().trim().max(300),
    diet: EvalDiet,
    allergens: z.array(z.string().trim().min(1).max(40)).max(20),
    defaultBudget: z.number().positive().max(100000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "At least one field is required");
