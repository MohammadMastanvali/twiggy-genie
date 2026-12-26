import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { prisma } from "@twiggy/database";
import { signToken, clock } from "@twiggy/core";
import { mkUser } from "@twiggy/core/testing";
import { createMcpApp } from "../../../apps/mcp-server/src/transport/http.js";
import { confirmOrder, createAgentApp, newSession, offlinePlanner, openAICompatible, runTurn, updateStated, type AgentEvent, type Msg, type Provider, type Session } from "../src/index.js";

// These cases cover the flow without app approval; strict approval is tested in approval.test.ts.
process.env.MCP_REQUIRE_APP_APPROVAL = "false";
const listen = (s: http.Server) => new Promise<string>((r) => s.listen(0, () => r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));
let mcp: http.Server; let mcpUrl: string;
beforeAll(async () => { mcp = http.createServer(createMcpApp()); mcpUrl = `${await listen(mcp)}/mcp`; });
afterAll(() => new Promise((r) => mcp.close(r)));
afterEach(() => { clock.now = () => new Date(); });

type Step = string | [string, object];
/** A scripted "model": each complete() consumes one step (a tool call or final text). */
function scripted(steps: Step[], seen: Msg[][] = [], tools: string[] = []): Provider {
  return {
    name: "scripted", model: "test",
    async complete(messages, defs, onText) {
      seen.push(messages); tools.splice(0, tools.length, ...defs.map((d) => d.function.name));
      const s = steps.shift() ?? "Done.";
      const usage = { input: 1, output: 1 };
      if (typeof s === "string") { onText(s); return { content: s, toolCalls: [], usage }; }
      return { content: "", usage, toolCalls: [{ id: `c${steps.length}_${seen.length}`, type: "function", function: { name: s[0], arguments: JSON.stringify(s[1]) } }] };
    },
  };
}
async function setup(o: Parameters<typeof mkUser>[0] = {}) {
  const user = await mkUser(o);
  const token = signToken(user.id, user.tokenVersion);
  const session: Session = newSession();
  const events: AgentEvent[] = [];
  const say = async (provider: Provider, message: string) => {
    events.length = 0;
    await runTurn(session, message, { provider, mcpUrl, token, emit: (e) => events.push(e) });
    return events.filter((e) => e.type === "text").map((e: any) => e.delta).join("");
  };
  const orders = () => prisma.order.count({ where: { userId: user.id } });
  return { user, token, session, events, say, orders };
}
const addPaneer: Step = ["add_to_cart", { dishId: "d-paneer" }];

describe("approval gate", () => {
  it("previews automatically, never offers place_order to the model, and places only after the user says yes", async () => {
    const t = await setup(); const tools: string[] = []; const seen: Msg[][] = [];
    const text = await t.say(scripted([addPaneer, "Added."], seen, tools), "paneer please");
    expect(tools).toHaveLength(7);
    expect(tools).not.toContain("place_order");
    expect(text).toContain('Reply "yes"');
    expect(t.session.pending).not.toBeNull();
    expect(JSON.stringify(seen)).not.toContain("cf_");
    expect(await t.orders()).toBe(0);
    await t.say(scripted([]), "yes");
    expect(await t.orders()).toBe(1);
  });
  it("refuses a model that tries to place or cancel by itself", async () => {
    const t = await setup(); const seen: Msg[][] = [];
    await t.say(scripted([addPaneer, ["place_order", { confirmationId: "x" }], ["cancel_order", { orderId: "x" }], "ok"], seen), "paneer");
    expect(seen.at(-1)!.filter((m) => m.role === "tool" && m.content!.includes("NOT_ALLOWED"))).toHaveLength(2);
    expect(await t.orders()).toBe(0);
  });
  it("an ambiguous reply is not approval", async () => {
    const t = await setup();
    await t.say(scripted([addPaneer]), "paneer");
    await t.say(scripted(["Sure, which change?"]), "yes but make it two");
    expect(await t.orders()).toBe(0);
  });
  it("over-budget and above-2000 orders need a second, amount-specific approval", async () => {
    const t = await setup({ diet: "NON_VEGETARIAN", defaultBudget: 500 });
    await t.say(scripted([["add_to_cart", { dishId: "d-pricey" }]]), "party platter");
    const total = t.session.pending!.summary.total;
    expect(await t.say(scripted([]), "yes")).toContain(`confirm ${total}`);
    await t.say(scripted([]), "yes");
    expect(await t.orders()).toBe(0);
    await t.say(scripted([]), `confirm ${total}`);
    expect(await t.orders()).toBe(1);
  });
  it("UI confirm without the required tick boxes is rejected by the backend", async () => {
    const t = await setup({ diet: "NON_VEGETARIAN" });
    await t.say(scripted([["add_to_cart", { dishId: "d-pricey" }]]), "platter");
    const deps = { provider: scripted([]), mcpUrl, token: t.token, emit: () => {} };
    await confirmOrder(t.session, { overBudget: false, highValue: false }, deps);
    expect(await t.orders()).toBe(0);
    await confirmOrder(t.session, { overBudget: true, highValue: true }, deps);
    expect(await t.orders()).toBe(1);
  });
  it("modifying the cart replaces the preview; the order reflects the modified cart", async () => {
    const t = await setup();
    await t.say(scripted([addPaneer]), "paneer");
    const first = t.session.pending!.confirmationId;
    await t.say(scripted([["add_to_cart", { dishId: "d-paneer", quantity: 2, mode: "set" }]]), "make it two");
    expect(t.session.pending!.confirmationId).not.toBe(first);
    await t.say(scripted([]), "go ahead");
    const [order] = await prisma.order.findMany({ where: { userId: t.user.id }, include: { items: true } });
    expect(order!.items[0]!.quantity).toBe(2);
  });
  it("an expired preview cannot be approved", async () => {
    const t = await setup();
    await t.say(scripted([addPaneer]), "paneer");
    clock.now = () => new Date(Date.now() + 301_000);
    expect(await t.say(scripted([]), "yes")).toContain("expired");
    expect(await t.orders()).toBe(0);
  });
});

describe("stated constraints", () => {
  it("are applied even when the model omits them", async () => {
    const t = await setup({ diet: "NON_VEGETARIAN" });
    await t.say(scripted([["add_to_cart", { dishId: "d-peanut" }], "x"]), "order a chaat, no peanuts");
    expect(await prisma.cartItem.count({ where: { cart: { userId: t.user.id } } })).toBe(0);
  });
  it("a model cannot raise the budget the user typed", async () => {
    const t = await setup({ defaultBudget: 5000 });
    await t.say(scripted([addPaneer, ["preview_order", { budget: 100000 }]]), "paneer under 100");
    expect(t.session.pending!.requiresBudgetApproval).toBe(true);
  });
  it("parses budget, ETA, allergens and diet without confusing minutes with rupees", () => {
    expect(updateStated({ avoidAllergens: [] }, "spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian"))
      .toEqual({ budget: 300, maxEtaMinutes: 30, avoidAllergens: ["peanuts"], requireDiet: "veg" });
    expect(updateStated({ avoidAllergens: [] }, "non-veg within 45 mins")).toEqual({ maxEtaMinutes: 45, avoidAllergens: [] });
    expect(updateStated({ avoidAllergens: [] }, "one veg biryani").requireDiet).toBeUndefined();
  });
});

describe("offline planner over real MCP", () => {
  it("asks when vague, orders when specific", async () => {
    const t = await setup();
    expect(await t.say(offlinePlanner(), "something nice")).toContain("?");
    await t.say(offlinePlanner(), "jain dal fry");
    await t.say(offlinePlanner(), "yes");
    expect(await t.orders()).toBe(1);
    expect(await t.say(offlinePlanner(), "where is my order?")).toContain("placed");
  });
});

describe("OpenAI-compatible wire format", () => {
  it("assembles streamed text, fragmented tool arguments, extra_content and usage; retries 429", async () => {
    let hits = 0; let body: any;
    const srv = http.createServer((req, res) => {
      let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => {
        if (hits++ === 0) { res.writeHead(429, { "retry-after": "0.01" }); return res.end(); }
        body = JSON.parse(raw);
        const send = (o: object) => res.write(`data: ${JSON.stringify(o)}\n\n`);
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        send({ choices: [{ delta: { content: "Hi" } }] });
        send({ choices: [{ delta: { tool_calls: [{ index: 0, id: "a", function: { name: "get_menu", arguments: '{"restaur' } }], } }] });
        send({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'antId":"R001"}' }, extra_content: { sig: 1 } }] } }] });
        send({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } });
        res.end("data: [DONE]\n\n");
      });
    });
    const url = await listen(srv);
    let streamed = "";
    const r = await openAICompatible({ name: "x", baseUrl: url, apiKey: "k", model: "m" }).complete([{ role: "user", content: "q" }], [], (d) => (streamed += d));
    srv.close();
    expect(body).toMatchObject({ model: "m", stream: true });
    expect(streamed).toBe("Hi");
    expect(r.toolCalls).toEqual([{ id: "a", type: "function", function: { name: "get_menu", arguments: '{"restaurantId":"R001"}' }, extra_content: { sig: 1 } }]);
    expect(r.usage).toEqual({ input: 7, output: 3 });
  });
});

describe("agent HTTP API", () => {
  it("requires a genuine token and isolates sessions between users", async () => {
    const srv = http.createServer(createAgentApp({ provider: offlinePlanner(), mcpUrl }));
    const url = await listen(srv);
    const post = (path: string, token: string, body: object) => fetch(url + path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    expect((await post("/chat", "junk", { sessionId: "abcdefgh", message: "hi" })).status).toBe(401);
    const a = await setup(), b = await setup();
    const res = await post("/chat", a.token, { sessionId: "shared-id-123", message: "jain dal fry" });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(await res.text()).toContain('"type":"preview"');
    expect(await (await post("/confirm", b.token, { sessionId: "shared-id-123" })).text()).toContain("nothing waiting");
    expect(await a.orders()).toBe(0);
    await (await post("/confirm", a.token, { sessionId: "shared-id-123" })).text();
    expect(await a.orders()).toBe(1);
    srv.close();
  });
});
