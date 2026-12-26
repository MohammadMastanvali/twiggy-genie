import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";

process.env.JWT_SECRET ??= "test-secret-test-secret-test-secret-123";
const { createApp } = await import("../src/app.js");
const app = createApp();

describe("POST /api/eval/token", () => {
  it("returns { token } and creates isolated users", async () => {
    const body = { diet: "veg", allergens: ["peanuts"], city: "Hyderabad", budget: 500 };
    const a = await request(app).post("/api/eval/token").send(body);
    const b = await request(app).post("/api/eval/token").send(body);
    expect(a.status).toBe(200);
    expect(Object.keys(a.body)).toEqual(["token"]);
    expect(a.body.token).not.toEqual(b.body.token);
    const pa = await request(app).get("/api/profile").set("Authorization", `Bearer ${a.body.token}`);
    const pb = await request(app).get("/api/profile").set("Authorization", `Bearer ${b.body.token}`);
    expect(pa.body.id).not.toEqual(pb.body.id);
    expect(pa.body.diet).toBe("VEGETARIAN");
    expect(pa.body.allergens).toEqual(["peanuts"]);
    expect(pa.body.passwordHash).toBeUndefined();
  });
  it("rejects invalid input with useful errors", async () => {
    const r = await request(app).post("/api/eval/token").send({ diet: "vegan", city: "", budget: -5 });
    expect(r.status).toBe(400);
    expect(r.body.issues.length).toBeGreaterThan(0);
  });
});

describe("auth", () => {
  it("rejects missing/invalid tokens", async () => {
    expect((await request(app).get("/api/profile")).status).toBe(401);
    expect((await request(app).get("/api/profile").set("Authorization", "Bearer nope")).status).toBe(401);
  });
  it("register -> login -> logout revokes token", async () => {
    const email = `u${Date.now()}@test.com`;
    const reg = await request(app).post("/api/auth/register").send({ fullName: "T", email, password: "password123", city: "Hyderabad" });
    expect(reg.status).toBe(201);
    const login = await request(app).post("/api/auth/login").send({ email, password: "password123" });
    expect(login.status).toBe(200);
    expect((await request(app).post("/api/auth/login").send({ email, password: "wrongpass1" })).status).toBe(401);
    const t = login.body.token;
    expect((await request(app).post("/api/auth/logout").set("Authorization", `Bearer ${t}`)).status).toBe(204);
    expect((await request(app).get("/api/profile").set("Authorization", `Bearer ${t}`)).status).toBe(401);
  });
});

describe("eval token with an official-dataset profile", () => {
  it("accepts a profile without budget and returns only { token }", async () => {
    const r = await request(createApp()).post("/api/eval/token").send({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    expect(r.status).toBe(200);
    expect(Object.keys(r.body)).toEqual(["token"]);
  });
});
