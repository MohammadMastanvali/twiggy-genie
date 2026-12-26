import { Router, type Request, type Response, type NextFunction } from "express";
import {
  AddToCartInput, GetMenuInput, PlaceOrderInput, PreviewOrderInput, SearchRestaurantsInput,
  addToCart, cancelOrder, clearCart, getCartView, getDish, getMenu, getOrder, getRestaurant, listOrders, placeOrder,
  previewOrder, approveOrder, pendingApproval, removeCartItem, searchDishes, searchRestaurants, updateCartItem,
} from "@twiggy/core";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";

const NUM = new Set(["maxPrice", "minRating", "maxEtaMinutes", "limit", "minSpice", "maxSpice"]);
const BOOL = new Set(["vegOnly", "jainFriendly", "includeClosed", "includeUnsafe"]);
/** Query strings arrive as text; coerce only the known numeric/boolean keys so zod can validate strictly. */
function coerce(q: Request["query"]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(q)) {
    if (typeof v !== "string") continue;
    out[k] = NUM.has(k) ? (v.trim() === "" ? NaN : Number(v)) : BOOL.has(k) ? (v === "true" ? true : v === "false" ? false : v) : v;
  }
  return out;
}
const h = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

export const commerceRouter = Router();
commerceRouter.use(requireAuth);

// ---- restaurants & menus ----
const search = h(async (req, res) => { res.json(await searchRestaurants(req.user!, SearchRestaurantsInput.parse(coerce(req.query)))); });
commerceRouter.get("/restaurants", search);
commerceRouter.get("/restaurants/search", search); // must be registered before /:id
commerceRouter.get("/restaurants/:id", h(async (req, res) => { res.json(await getRestaurant(req.user!, req.params.id!)); }));
commerceRouter.get("/restaurants/:id/menu", h(async (req, res) => {
  res.json(await getMenu(req.user!, GetMenuInput.parse({ ...coerce(req.query), restaurantId: req.params.id })));
}));
commerceRouter.get("/dishes", h(async (req, res) => {
  const q = z.object({ restaurantId: z.string().optional(), query: z.string().optional(), maxPrice: z.number().positive().optional(), minSpice: z.number().int().min(0).max(5).optional(), maxSpice: z.number().int().min(0).max(5).optional(), includeUnsafe: z.boolean().optional(), limit: z.number().int().min(1).max(100).default(20) }).parse(coerce(req.query));
  res.json(await searchDishes(req.user!, q));
}));
commerceRouter.get("/dishes/:id", h(async (req, res) => { res.json(await getDish(req.user!, req.params.id!)); }));

// ---- cart ----
commerceRouter.get("/cart", h(async (req, res) => { res.json(await getCartView(req.user!)); }));
commerceRouter.post("/cart/items", h(async (req, res) => { res.status(201).json(await addToCart(req.user!, AddToCartInput.parse(req.body))); }));
commerceRouter.patch("/cart/items/:id", h(async (req, res) => {
  const { quantity } = z.object({ quantity: z.number().int().min(0).max(50) }).parse(req.body);
  res.json(await updateCartItem(req.user!, req.params.id!, quantity));
}));
commerceRouter.delete("/cart/items/:id", h(async (req, res) => { res.json(await removeCartItem(req.user!, req.params.id!)); }));
commerceRouter.delete("/cart", h(async (req, res) => { res.json(await clearCart(req.user!)); }));

// ---- orders ----
commerceRouter.post("/orders/preview", h(async (req, res) => { res.json(await previewOrder(req.user!, PreviewOrderInput.parse(req.body ?? {}))); }));
commerceRouter.get("/orders/pending", h(async (req, res) => { res.json(await pendingApproval(req.user!)); }));
commerceRouter.post("/orders/approve", h(async (req, res) => {
  const body = z.object({ id: z.string().max(64).optional(), confirmationId: z.string().max(128).optional(), approveOverBudget: z.boolean().optional(), approveHighValue: z.boolean().optional() }).strict().parse(req.body);
  res.json(await approveOrder(req.user!, body));
}));
commerceRouter.post("/orders", h(async (req, res) => { res.status(201).json(await placeOrder(req.user!, PlaceOrderInput.parse(req.body ?? {}))); }));
commerceRouter.get("/orders", h(async (req, res) => { res.json(await listOrders(req.user!)); }));
commerceRouter.get("/orders/:id", h(async (req, res) => { res.json(await getOrder(req.user!, req.params.id!)); }));
commerceRouter.post("/orders/:id/cancel", h(async (req, res) => { res.json(await cancelOrder(req.user!, req.params.id!)); }));
