import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

const app = createApp();
const token = async (b: object = { diet: "veg", allergens: ["peanuts"], city: "Hyderabad", budget: 500 }) =>
  (await request(app).post("/api/eval/token").send(b)).body.token as string;
const as = (t: string) => ({ Authorization: `Bearer ${t}` });

describe("commerce REST API end to end", () => {
  it("requires auth on every commerce route", async () => {
    for (const [m, p] of [["get", "/api/restaurants"], ["get", "/api/cart"], ["post", "/api/orders"], ["get", "/api/orders"]] as const)
      expect((await (request(app) as any)[m](p)).status).toBe(401);
  });

  it("search → menu → cart → preview → place → track → cancel, with all guardrails over HTTP", async () => {
    const t = await token();
    const s = await request(app).get("/api/restaurants/search?maxPrice=300&limit=5").set(as(t));
    expect(s.status).toBe(200);
    expect(s.body.restaurants.length).toBeGreaterThan(0);
    const menu = await request(app).get("/api/restaurants/r-open/menu?limit=100").set(as(t));
    expect(menu.body.dishes.find((d: any) => d.id === "d-peanut")).toBeUndefined(); // hidden for peanut-allergic user
    expect((await request(app).post("/api/cart/items").set(as(t)).send({ dishId: "d-peanut", quantity: 1 })).body.error).toBe("UNSAFE_DISH");
    expect((await request(app).post("/api/cart/items").set(as(t)).send({ dishId: "d-chicken" })).status).toBe(422); // veg user
    const add = await request(app).post("/api/cart/items").set(as(t)).send({ dishId: "d-paneer", quantity: 2 });
    expect(add.status).toBe(201);
    const itemId = add.body.items[0].id;
    expect((await request(app).patch(`/api/cart/items/${itemId}`).set(as(t)).send({ quantity: 1 })).body.subtotal).toBe(200);

    expect((await request(app).post("/api/orders").set(as(t)).send({})).body.error).toBe("CONFIRMATION_REQUIRED");
    const pv = await request(app).post("/api/orders/preview").set(as(t)).send({});
    expect(pv.status).toBe(200);
    expect(pv.body.confirmationId).toMatch(/^cf_/);
    const placed = await request(app).post("/api/orders").set(as(t)).send({ confirmationId: pv.body.confirmationId });
    expect(placed.status).toBe(201);
    expect((await request(app).post("/api/orders").set(as(t)).send({ confirmationId: pv.body.confirmationId })).status).toBe(409);

    const id = placed.body.id;
    expect((await request(app).get(`/api/orders/${id}`).set(as(t))).body.status).toBe("PLACED");
    const other = await token();
    expect((await request(app).get(`/api/orders/${id}`).set(as(other))).status).toBe(404);
    expect((await request(app).post(`/api/orders/${id}/cancel`).set(as(other))).status).toBe(404);
    expect((await request(app).post(`/api/orders/${id}/cancel`).set(as(t))).body.order.status).toBe("CANCELLED");
    expect((await request(app).get("/api/orders").set(as(other))).body).toEqual([]);
  });

  it("validates query/body input", async () => {
    const t = await token();
    expect((await request(app).get("/api/restaurants?limit=abc").set(as(t))).status).toBe(400);
    expect((await request(app).post("/api/cart/items").set(as(t)).send({ quantity: 1 })).status).toBe(400);
    expect((await request(app).get("/api/restaurants/nope").set(as(t))).status).toBe(404);
  });

  it("works for every eval diet value", async () => {
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
      const t = await token({ diet, allergens: [], city: "Hyderabad", budget: 500 });
      expect((await request(app).get("/api/restaurants").set(as(t))).status).toBe(200);
    }
  });
});
