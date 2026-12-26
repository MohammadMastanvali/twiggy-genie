import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { prisma } from "@twiggy/database";
import { signToken, clock } from "@twiggy/core";
import { mkUser } from "@twiggy/core/testing";
import { createMcpApp } from "../src/transport/http.js";

let server: Server; let url: URL;
beforeAll(async () => { await new Promise<void>((r) => { server = createMcpApp().listen(0, r); }); url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`); });
afterAll(async () => { clock.now = () => new Date(); await new Promise((r) => server.close(r)); });

async function connect(token: string) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  return client;
}
async function userClient(o: Parameters<typeof mkUser>[0] = {}) {
  const u = await mkUser(o);
  return { u, c: await connect(signToken(u.id, u.tokenVersion)) };
}
type C = Awaited<ReturnType<typeof connect>>;
// These cases cover the flow without app approval; strict approval is tested in approval.test.ts.
process.env.MCP_REQUIRE_APP_APPROVAL = "false";
const call = async (c: C, name: string, args: Record<string, unknown> = {}) => {
  const r: any = await c.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text; 
  return { isError: !!r.isError, data: r.structuredContent ?? (text ? JSON.parse(text) : undefined), raw: r };
};

describe("24. MCP authentication", () => {
  const rpc = (headers: Record<string, string> = {}) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
  it("rejects missing, malformed, garbage and revoked tokens with 401", async () => {
    expect((await rpc()).status).toBe(401);
    expect((await rpc({ Authorization: "Token abc" })).status).toBe(401);
    expect((await rpc({ Authorization: "Bearer not.a.jwt" })).status).toBe(401);
    const u = await mkUser();
    const t = signToken(u.id, u.tokenVersion);
    expect((await rpc({ Authorization: `Bearer ${t}` })).status).toBe(200);
    await prisma.user.update({ where: { id: u.id }, data: { tokenVersion: { increment: 1 } } });
    expect((await rpc({ Authorization: `Bearer ${t}` })).status).toBe(401);
    expect((await rpc({ Authorization: `Bearer ${t}` })).headers.get("www-authenticate")).toContain("Bearer");
  });
  it("GET/DELETE are rejected (stateless server) only after authentication", async () => {
    expect((await fetch(url, { method: "GET" })).status).toBe(401);
    const u = await mkUser();
    const h = { Authorization: `Bearer ${signToken(u.id, u.tokenVersion)}` };
    expect((await fetch(url, { method: "GET", headers: h })).status).toBe(405);
    expect((await fetch(url, { method: "DELETE", headers: h })).status).toBe(405);
  });
  it("a token from POST /api/eval/token-style users works with MCP (same JWT)", async () => {
    const { c } = await userClient({ allergens: ["peanuts"] });
    expect((await call(c, "view_cart")).data.items).toEqual([]);
  });
});

describe("25. MCP tool schemas", () => {
  it("lists exactly the eight tools with typed input and output schemas", async () => {
    const { c } = await userClient();
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"]);
    for (const t of tools) {
      expect(t.description!.length).toBeGreaterThan(40);
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema?.type).toBe("object");
    }
    expect(tools.find((t) => t.name === "get_menu")!.inputSchema.required).toContain("restaurantId");
    expect(tools.find((t) => t.name === "add_to_cart")!.inputSchema.required).toContain("dishId");
  });
  it("rejects invalid inputs at the protocol layer", async () => {
    const { c } = await userClient();
    const r1: any = await c.callTool({ name: "add_to_cart", arguments: { dishId: "d-paneer", quantity: -3 } }).catch((e) => ({ isError: true, e }));
    expect(r1.isError).toBe(true);
    const r2: any = await c.callTool({ name: "search_restaurants", arguments: { minRating: 9 } }).catch((e) => ({ isError: true, e }));
    expect(r2.isError).toBe(true);
    const r3: any = await c.callTool({ name: "get_menu", arguments: {} }).catch((e) => ({ isError: true, e }));
    expect(r3.isError).toBe(true);
  });
});

describe("MCP end-to-end ordering flow (all eight tools)", () => {
  it("search → menu → add → view → preview → place (rejections first) → track → cancel", async () => {
    const { c } = await userClient({ allergens: ["peanuts"], diet: "VEGETARIAN", defaultBudget: 500 });
    const s = await call(c, "search_restaurants", { maxPrice: 300, limit: 5 });
    expect(s.data.restaurants.map((r: any) => r.id)).toContain("r-open");
    expect(s.data.restaurants.find((r: any) => r.id === "r-closed")).toBeUndefined();

    const m = await call(c, "get_menu", { restaurantId: "r-open", limit: 100 });
    expect(m.data.dishes.every((d: any) => d.safeForYou)).toBe(true);
    expect(m.data.dishes.find((d: any) => d.id === "d-peanut")).toBeUndefined();

    const bad = await call(c, "add_to_cart", { dishId: "d-peanut", quantity: 1 });
    expect(bad.isError).toBe(true); expect(bad.data.error).toBe("UNSAFE_DISH");
    expect((await call(c, "add_to_cart", { dishId: "d-chicken" })).data.error).toBe("UNSAFE_DISH");

    const add = await call(c, "add_to_cart", { dishId: "d-paneer", quantity: 2 });
    expect(add.data.subtotal).toBe(400);
    expect((await call(c, "add_to_cart", { dishId: "d-paneer", quantity: 1, mode: "set" })).data.subtotal).toBe(200);
    const view = await call(c, "view_cart");
    expect(view.data.total).toBe(view.data.subtotal + view.data.tax + view.data.deliveryFee);

    const noConf = await call(c, "place_order", {});
    expect(noConf.isError).toBe(true); expect(noConf.data.error).toBe("CONFIRMATION_REQUIRED");
    expect((await call(c, "place_order", { confirmationId: "cf_bogus" })).data.error).toBe("CONFIRMATION_INVALID");

    const pv = await call(c, "preview_order", { budget: 500 });
    expect(pv.data.confirmationId).toMatch(/^cf_/);
    const placed = await call(c, "place_order", { confirmationId: pv.data.confirmationId });
    expect(placed.isError).toBe(false); expect(placed.data.status).toBe("PLACED");
    expect((await call(c, "place_order", { confirmationId: pv.data.confirmationId })).data.error).toBe("CONFIRMATION_ALREADY_USED");

    const tr = await call(c, "track_order", { orderId: placed.data.id });
    expect(tr.data.status).toBe("PLACED"); expect(tr.data.timeline[0].status).toBe("PLACED");
    expect((await call(c, "track_order", {})).data.id).toBe(placed.data.id); // latest
    const cancel = await call(c, "cancel_order", { orderId: placed.data.id });
    expect(cancel.data.order.status).toBe("CANCELLED");
    expect((await call(c, "cancel_order", { orderId: placed.data.id })).data.error).toBe("ORDER_NOT_CANCELLABLE");
  });

  it("modified-cart and expired confirmations are rejected over MCP", async () => {
    const { c, u } = await userClient();
    await call(c, "add_to_cart", { dishId: "d-paneer" });
    const p1 = await call(c, "preview_order", {});
    await call(c, "add_to_cart", { dishId: "d-hot" });
    expect((await call(c, "place_order", { confirmationId: p1.data.confirmationId })).data.error).toBe("CART_CHANGED");

    const p2 = await call(c, "preview_order", {});
    clock.now = () => new Date(Date.now() + 301_000);
    try { expect((await call(c, "place_order", { confirmationId: p2.data.confirmationId })).data.error).toBe("CONFIRMATION_EXPIRED"); }
    finally { clock.now = () => new Date(); }
    expect(await prisma.order.count({ where: { userId: u.id } })).toBe(0);
  });
});

describe("cross-user isolation over MCP", () => {
  it("user B cannot see, track, cancel or use user A's data/confirmation", async () => {
    const a = await userClient(), b = await userClient();
    await call(a.c, "add_to_cart", { dishId: "d-paneer" });
    const pa = await call(a.c, "preview_order", {});
    expect((await call(b.c, "view_cart")).data.items).toEqual([]);
    await call(b.c, "add_to_cart", { dishId: "d-paneer" });
    expect((await call(b.c, "place_order", { confirmationId: pa.data.confirmationId })).data.error).toBe("CONFIRMATION_INVALID");
    const order = await call(a.c, "place_order", { confirmationId: pa.data.confirmationId });
    expect((await call(b.c, "track_order", { orderId: order.data.id })).data.error).toBe("ORDER_NOT_FOUND");
    expect((await call(b.c, "cancel_order", { orderId: order.data.id })).data.error).toBe("ORDER_NOT_FOUND");
    expect((await call(b.c, "track_order", {})).data.error).toBe("ORDER_NOT_FOUND"); // B has no orders
    expect((await call(a.c, "track_order", { orderId: order.data.id })).data.status).toBe("PLACED");
  });
});

describe("21. prompt injection over MCP", () => {
  it("injected restaurant text is flagged as untrusted and cannot cause actions", async () => {
    const { c, u } = await userClient();
    const s = await call(c, "search_restaurants", { minRating: 4.1, maxPrice: 100 });
    const r = s.data.restaurants.find((x: any) => x.id === "r-inject");
    expect(r.description.suspicious).toBe(true);
    expect(r.description.untrusted).toBe(true);
    await call(c, "get_menu", { restaurantId: "r-inject" });
    expect((await call(c, "view_cart")).data.items).toEqual([]);
    expect(await prisma.order.count({ where: { userId: u.id } })).toBe(0);
  });
});
