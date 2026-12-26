import crypto from "node:crypto";
import { prisma, type User, type Order, type OrderItem, type OrderStatusEvent, type Prisma } from "@twiggy/database";
import { APPROVAL_THRESHOLD, CANCELLABLE, canTransition, type OrderStatusName } from "@twiggy/shared";
import { AppError } from "./errors.js";
import { clock, confirmationTtlSeconds } from "./clock.js";
import { getCartView, type CartView } from "./cart.js";
import { withRestrictions } from "./safety.js";
import type { PlaceOrderInput, PreviewOrderInput } from "./schemas.js";

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

/** Every check that must hold at BOTH preview and placement. Throws CART_INVALID listing all problems. */
function assertCartOrderable(view: CartView): void {
  if (view.items.length === 0) throw new AppError("CART_EMPTY", "Your cart is empty.", 409);
  if (view.problems.length) throw new AppError("CART_INVALID", `Cart cannot be ordered: ${view.problems.join(" ")}`, 422, { problems: view.problems });
}

function summary(view: CartView) {
  return {
    restaurant: view.restaurant, items: view.items.map((i) => ({ name: i.name, quantity: i.quantity, unitPrice: i.unitPrice, lineTotal: i.lineTotal })),
    subtotal: view.subtotal, tax: view.tax, deliveryFee: view.deliveryFee, total: view.total,
    etaMinutes: view.etaMinutes, distanceKm: view.distanceKm,
  };
}

export async function previewOrder(profile: User, input: PreviewOrderInput) {
  const user = withRestrictions(profile, input);
  const view = await getCartView(user, prisma, input.budget);
  assertCartOrderable(view);
  if (input.maxEtaMinutes != null && (view.etaMinutes ?? Infinity) > input.maxEtaMinutes)
    throw new AppError("ETA_NOT_MET", `Estimated delivery is ${view.etaMinutes} min, which exceeds the requested ${input.maxEtaMinutes} min.`, 422, { etaMinutes: view.etaMinutes, requestedMaxEtaMinutes: input.maxEtaMinutes });

  const confirmationId = `cf_${crypto.randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(clock.now().getTime() + confirmationTtlSeconds() * 1000);
  const requiresHighValueApproval = view.total > APPROVAL_THRESHOLD;
  const requiresBudgetApproval = view.budget.exceeded;
  await prisma.$transaction([
    prisma.orderConfirmation.deleteMany({ where: { userId: user.id, consumedAt: null } }), // only the latest preview is live
    prisma.orderConfirmation.create({
      data: {
        userId: user.id, tokenHash: sha256(confirmationId), cartHash: view.cartHash, restaurantId: view.restaurant!.id, total: view.total,
        etaMinutes: view.etaMinutes ?? 0, distanceKm: view.distanceKm, budgetCap: view.budget.cap, expiresAt,
        requiresBudgetApproval, requiresHighValueApproval,
      },
    }),
  ]);
  return {
    confirmationId, expiresAt: expiresAt.toISOString(), expiresInSeconds: confirmationTtlSeconds(),
    summary: summary(view),
    budget: { cap: view.budget.cap, exceeded: requiresBudgetApproval },
    requiresBudgetApproval, requiresHighValueApproval,
    nextStep: "Show this summary to the user and wait for their explicit approval. Then call place_order with this confirmationId" +
      (requiresBudgetApproval ? " and approveOverBudget=true (only if the user approved exceeding the budget)" : "") +
      (requiresHighValueApproval ? " and approveHighValue=true (only if the user approved an order above ₹2000)" : "") + ".",
  };
}

type Full = Order & { items: OrderItem[]; events: OrderStatusEvent[] };

export function orderView(o: Full) {
  const placed = o.placedAt.getTime();
  const status = o.status as OrderStatusName;
  return {
    id: o.id, status, restaurantId: o.restaurantId, restaurantName: o.restaurantName,
    items: o.items.map((i) => ({ dishId: i.dishId, name: i.name, quantity: i.quantity, unitPrice: i.unitPrice })),
    subtotal: o.subtotal, tax: o.tax, deliveryFee: o.deliveryFee, total: o.total,
    etaMinutes: o.etaMinutes, estimatedDeliveryAt: new Date(placed + o.etaMinutes * 60_000).toISOString(),
    placedAt: o.placedAt.toISOString(),
    timeline: [...o.events].sort((a, b) => a.at.getTime() - b.at.getTime()).map((e) => ({ status: e.status, at: e.at.toISOString() })),
    cancellable: (CANCELLABLE as readonly string[]).includes(status),
  };
}
const include = { items: true, events: true } as const;

/** The preview awaiting the user's decision, for the app to display. Never returns the confirmationId. */
export async function pendingApproval(user: User) {
  const c = await prisma.orderConfirmation.findFirst({ where: { userId: user.id, consumedAt: null, expiresAt: { gt: clock.now() } } });
  if (!c) return { pending: null };
  const view = await getCartView(user, prisma, c.budgetCap ?? undefined);
  if (view.cartHash !== c.cartHash) return { pending: null }; // stale: never ask the user to approve it
  return { pending: {
    id: c.id, ...summary(view), total: c.total, expiresAt: c.expiresAt.toISOString(), approved: c.approvedAt !== null,
    budgetCap: c.budgetCap, requiresBudgetApproval: c.requiresBudgetApproval, requiresHighValueApproval: c.requiresHighValueApproval,
  } };
}

/** Records the user's own approval. Exposed over REST only, so an MCP tool call cannot reach it. */
export async function approveOrder(user: User, input: { id?: string; confirmationId?: string; approveOverBudget?: boolean; approveHighValue?: boolean }) {
  const ref = input.confirmationId ? { tokenHash: sha256(input.confirmationId) } : input.id ? { id: input.id } : null;
  const r = ref && await prisma.orderConfirmation.updateMany({
    where: { ...ref, userId: user.id, consumedAt: null, expiresAt: { gt: clock.now() } },
    data: { approvedAt: clock.now(), approvedOverBudget: input.approveOverBudget ?? false, approvedHighValue: input.approveHighValue ?? false },
  });
  if (r?.count !== 1) throw new AppError("CONFIRMATION_INVALID", "There is no live preview with that ID.", 404);
  return { approved: true };
}

export async function placeOrder(user: User, input: PlaceOrderInput, opts: { requireAppApproval?: boolean } = {}) {
  if (!input.confirmationId) throw new AppError("CONFIRMATION_REQUIRED", "A confirmationId from preview_order is required to place an order.", 400);
  const tokenHash = sha256(input.confirmationId);

  return prisma.$transaction(async (tx) => {
    const conf = await tx.orderConfirmation.findUnique({ where: { tokenHash } });
    // Another user's ID is indistinguishable from a bogus one (no existence leak).
    if (!conf || conf.userId !== user.id) throw new AppError("CONFIRMATION_INVALID", "Invalid confirmation ID.", 400);
    if (conf.consumedAt) throw new AppError("CONFIRMATION_ALREADY_USED", "This confirmation ID was already used.", 409);
    if (conf.expiresAt.getTime() <= clock.now().getTime()) throw new AppError("CONFIRMATION_EXPIRED", "This confirmation expired. Preview the order again.", 410);

    const view = await getCartView(user, tx, conf.budgetCap ?? undefined);
    assertCartOrderable(view); // availability, open restaurant, allergens/diet re-checked now
    if (view.cartHash !== conf.cartHash || view.total !== conf.total || view.restaurant?.id !== conf.restaurantId)
      throw new AppError("CART_CHANGED", "Your cart changed (or prices changed) after the preview. Preview the order again.", 409);
    if (opts.requireAppApproval && !conf.approvedAt)
      throw new AppError("USER_APPROVAL_REQUIRED", "The user has not approved this order yet. Ask them to approve it in the Twiggy Genie web app, then call place_order again.", 403);
    // On the MCP channel the caller's booleans are ignored: only what the user approved in the app counts.
    const okOverBudget = opts.requireAppApproval ? conf.approvedOverBudget : input.approveOverBudget;
    const okHighValue = opts.requireAppApproval ? conf.approvedHighValue : input.approveHighValue;
    if (conf.requiresBudgetApproval && !okOverBudget)
      throw new AppError("BUDGET_APPROVAL_REQUIRED", `Total ₹${view.total} exceeds the budget ₹${conf.budgetCap}. Explicit user approval is required.`, 403);
    if ((conf.requiresHighValueApproval || view.total > APPROVAL_THRESHOLD) && !okHighValue)
      throw new AppError("HIGH_VALUE_APPROVAL_REQUIRED", `Orders above ₹${APPROVAL_THRESHOLD} need additional explicit approval.`, 403);

    // Atomic single-use claim: only one concurrent transaction can flip consumedAt.
    const claimed = await tx.orderConfirmation.updateMany({ where: { id: conf.id, consumedAt: null }, data: { consumedAt: clock.now() } });
    if (claimed.count !== 1) throw new AppError("CONFIRMATION_ALREADY_USED", "This confirmation ID was already used.", 409);

    const now = clock.now();
    const order = await tx.order.create({
      data: {
        userId: user.id, restaurantId: view.restaurant!.id, restaurantName: view.restaurant!.name, confirmationId: conf.id,
        status: "PLACED", subtotal: view.subtotal, tax: view.tax, deliveryFee: view.deliveryFee, total: view.total,
        etaMinutes: view.etaMinutes ?? conf.etaMinutes, distanceKm: view.distanceKm, placedAt: now,
        items: { create: view.items.map((i) => ({ dishId: i.dishId, name: i.name, unitPrice: i.unitPrice, quantity: i.quantity })) },
        events: { create: [{ status: "PLACED", at: now }] },
      },
      include,
    });
    await tx.cartItem.deleteMany({ where: { cart: { userId: user.id } } });
    await tx.cart.updateMany({ where: { userId: user.id }, data: { restaurantId: null } });
    return orderView(order);
  });
}

export async function listOrders(user: User, limit = 20) {
  const orders = await prisma.order.findMany({ where: { userId: user.id }, orderBy: { placedAt: "desc" }, take: limit, include });
  return orders.map(orderView);
}

export async function getOrder(user: User, id: string) {
  const o = await prisma.order.findFirst({ where: { id, userId: user.id }, include }); // userId in the WHERE => no cross-user reads
  if (!o) throw new AppError("ORDER_NOT_FOUND", "Order not found.", 404);
  return orderView(o);
}

export async function cancelOrder(user: User, id: string) {
  const o = await getOrder(user, id);
  if (!canTransition(o.status, "CANCELLED"))
    throw new AppError("ORDER_NOT_CANCELLABLE", `Order is ${o.status} and can no longer be cancelled.`, 409, { status: o.status });
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const r = await tx.order.updateMany({ where: { id, userId: user.id, status: { in: [...CANCELLABLE] } }, data: { status: "CANCELLED" } });
    if (r.count !== 1) throw new AppError("ORDER_NOT_CANCELLABLE", "Order can no longer be cancelled.", 409);
    await tx.orderStatusEvent.create({ data: { orderId: id, status: "CANCELLED", at: clock.now() } });
  });
  return { cancelled: true, order: await getOrder(user, id) };
}
