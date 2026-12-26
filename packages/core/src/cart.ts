import crypto from "node:crypto";
import { prisma, type User, type Prisma } from "@twiggy/database";
import { computeEtaMinutes, computeTotals, deliveryDistance } from "@twiggy/shared";
import { AppError } from "./errors.js";
import { dishSafety, withRestrictions } from "./safety.js";
import type { AddToCartInput } from "./schemas.js";

type Tx = Prisma.TransactionClient | typeof prisma;

export interface CartItemView {
  id: string; dishId: string; name: string; unitPrice: number; quantity: number; lineTotal: number;
  spiceLevel: number | null; safeForYou: boolean; unsafeReasons: string[]; available: boolean;
}
export interface CartView {
  restaurant: { id: string; name: string; isOpen: boolean } | null;
  items: CartItemView[];
  subtotal: number; tax: number; deliveryFee: number; total: number;
  distanceKm: number; etaMinutes: number | null; etaEstimated: boolean;
  budget: { cap: number | null; exceeded: boolean };
  requiresHighValueApproval: boolean;
  problems: string[];
  cartHash: string;
}

export function hashCart(userId: string, restaurantId: string | null, lines: Array<{ dishId: string; quantity: number; unitPrice: number }>): string {
  const canonical = JSON.stringify({ u: userId, r: restaurantId, l: [...lines].sort((a, b) => a.dishId.localeCompare(b.dishId)).map((l) => [l.dishId, l.quantity, l.unitPrice]) });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

/** Builds the cart view from current DB state: prices, availability and safety are always recomputed. */
export async function getCartView(user: User, db: Tx = prisma, budgetOverride?: number): Promise<CartView> {
  const cart = await db.cart.findUnique({
    where: { userId: user.id },
    include: { items: { orderBy: { id: "asc" } } },
  });
  const empty: CartView = {
    restaurant: null, items: [], subtotal: 0, tax: 0, deliveryFee: 0, total: 0, distanceKm: 0, etaMinutes: null, etaEstimated: false,
    budget: { cap: budgetOverride ?? user.defaultBudget ?? null, exceeded: false }, requiresHighValueApproval: false, problems: [],
    cartHash: hashCart(user.id, null, []),
  };
  if (!cart || cart.items.length === 0) return empty;

  const dishes = await db.dish.findMany({ where: { id: { in: cart.items.map((i) => i.dishId) } }, include: { restaurant: true } });
  const dishMap = new Map(dishes.map((d) => [d.id, d]));
  const problems: string[] = [];
  const items: CartItemView[] = [];
  for (const ci of cart.items) {
    const d = dishMap.get(ci.dishId);
    if (!d) { problems.push(`Dish ${ci.dishId} no longer exists.`); continue; }
    const s = dishSafety(d, user);
    if (!d.available) problems.push(`${d.name} is no longer available.`);
    if (!s.allowed) problems.push(`${d.name} is not safe for your profile: ${s.reasons.join(" ")}`);
    items.push({
      id: ci.id, dishId: d.id, name: d.name, unitPrice: d.price, quantity: ci.quantity, lineTotal: d.price * ci.quantity,
      spiceLevel: d.spiceLevel, safeForYou: s.allowed, unsafeReasons: s.reasons, available: d.available,
    });
  }
  const restaurant = dishes[0]?.restaurant ?? null;
  if (new Set(dishes.map((d) => d.restaurantId)).size > 1) problems.push("Cart mixes dishes from different restaurants. Clear it and start again.");
  if (restaurant && !restaurant.isOpen) problems.push(`${restaurant.name} is currently closed.`);
  const dist = restaurant ? deliveryDistance(restaurant, user) : { km: 0, estimated: false };
  const totals = computeTotals(items.map((i) => ({ unitPrice: i.unitPrice, quantity: i.quantity })), dist.km);
  const prep = restaurant ? Math.max(restaurant.prepMinutes, ...items.map((i) => dishMap.get(i.dishId)?.prepMinutes ?? 0)) : 0;
  const cap = budgetOverride ?? user.defaultBudget ?? null;
  return {
    restaurant: restaurant ? { id: restaurant.id, name: restaurant.name, isOpen: restaurant.isOpen } : null,
    items, ...totals, distanceKm: dist.km, etaMinutes: restaurant ? computeEtaMinutes(prep, dist.km) : null, etaEstimated: dist.estimated,
    budget: { cap, exceeded: cap != null && totals.total > cap }, problems,
    cartHash: hashCart(user.id, cart.restaurantId, items.map((i) => ({ dishId: i.dishId, quantity: i.quantity, unitPrice: i.unitPrice }))),
  };
}

export async function addToCart(profile: User, input: AddToCartInput): Promise<CartView> {
  const user = withRestrictions(profile, input);
  const dish = await prisma.dish.findUnique({ where: { id: input.dishId }, include: { restaurant: true } });
  if (!dish) throw new AppError("DISH_NOT_FOUND", "Dish not found.", 404);

  const existingCart = await prisma.cart.findUnique({ where: { userId: user.id }, include: { items: true } });
  const existing = existingCart?.items.find((i) => i.dishId === dish.id);
  const newQty = input.mode === "set" ? input.quantity : (existing?.quantity ?? 0) + input.quantity;

  // Removing never needs safety checks.
  if (newQty <= 0) {
    if (existing) await prisma.cartItem.delete({ where: { id: existing.id } });
    await resetEmptyCart(user.id);
    return getCartView(user);
  }
  if (newQty > 50) throw new AppError("QUANTITY_TOO_LARGE", "Maximum quantity per dish is 50.", 422);
  if (!dish.restaurant.isOpen) throw new AppError("RESTAURANT_CLOSED", `${dish.restaurant.name} is currently closed.`, 409);
  if (!dish.available) throw new AppError("DISH_UNAVAILABLE", `${dish.name} is currently unavailable.`, 409);
  const safety = dishSafety(dish, user);
  if (!safety.allowed) throw new AppError("UNSAFE_DISH", `${dish.name} cannot be added: ${safety.reasons.join(" ")}`, 422, { reasons: safety.reasons });

  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.upsert({ where: { userId: user.id }, create: { userId: user.id }, update: { updatedAt: new Date() } });
    // Row lock: concurrent adds for one user are serialised, so the one-restaurant rule cannot be raced.
    await tx.$queryRaw`SELECT id FROM "Cart" WHERE id = ${cart.id} FOR UPDATE`;
    const lines = await tx.cartItem.findMany({ where: { cartId: cart.id } });
    const dishes = lines.length ? await tx.dish.findMany({ where: { id: { in: lines.map((l) => l.dishId) } } }) : [];
    const other = dishes.find((d) => d.restaurantId !== dish.restaurantId);
    if (other) {
      throw new AppError("CART_RESTAURANT_MISMATCH", "Your cart has items from another restaurant. Clear the cart first to order from a different restaurant.", 409, { cartRestaurantId: other.restaurantId });
    }
    const current = lines.find((l) => l.dishId === dish.id)?.quantity ?? 0;
    const quantity = input.mode === "set" ? input.quantity : current + input.quantity;
    if (quantity > 50) throw new AppError("QUANTITY_TOO_LARGE", "Maximum quantity per dish is 50.", 422);
    await tx.cart.update({ where: { id: cart.id }, data: { restaurantId: dish.restaurantId } });
    await tx.cartItem.upsert({
      where: { cartId_dishId: { cartId: cart.id, dishId: dish.id } },
      create: { cartId: cart.id, dishId: dish.id, quantity }, update: { quantity },
    });
  });
  return getCartView(user);
}

async function resetEmptyCart(userId: string) {
  const cart = await prisma.cart.findUnique({ where: { userId }, include: { _count: { select: { items: true } } } });
  if (cart && cart._count.items === 0) await prisma.cart.update({ where: { id: cart.id }, data: { restaurantId: null } });
}

/** REST helpers addressed by cart-item id; ownership enforced via the cart's userId. */
export async function updateCartItem(user: User, itemId: string, quantity: number): Promise<CartView> {
  const item = await prisma.cartItem.findFirst({ where: { id: itemId, cart: { userId: user.id } } });
  if (!item) throw new AppError("CART_ITEM_NOT_FOUND", "Cart item not found.", 404);
  return addToCart(user, { dishId: item.dishId, quantity, mode: "set" });
}
export async function removeCartItem(user: User, itemId: string): Promise<CartView> {
  return updateCartItem(user, itemId, 0);
}
export async function clearCart(user: User): Promise<CartView> {
  await prisma.cartItem.deleteMany({ where: { cart: { userId: user.id } } });
  await resetEmptyCart(user.id);
  return getCartView(user);
}
