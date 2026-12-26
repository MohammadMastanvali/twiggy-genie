import { describe, it, expect } from "vitest";
import { evaluateDishSafety, allergenConflicts } from "../src/index.js";

const base = { dietType: "veg" as const, jainFriendly: true, allergens: [] as string[] | null };

describe("allergens", () => {
  it("blocks explicit peanut", () => {
    const r = evaluateDishSafety({ ...base, allergens: ["peanuts"] }, { diet: "VEGETARIAN", allergens: ["peanuts"] });
    expect(r.allowed).toBe(false);
  });
  it("treats groundnut as peanut", () => {
    expect(allergenConflicts(["Groundnut"], ["peanut"])).toEqual(["peanut"]);
  });
  it("blocks when allergen data is missing (unknown is unsafe)", () => {
    const r = evaluateDishSafety({ ...base, allergens: null }, { diet: "VEGETARIAN", allergens: ["peanuts"] });
    expect(r.allowed).toBe(false);
  });
  it("allows missing allergen data when user has no allergens", () => {
    const r = evaluateDishSafety({ ...base, allergens: null }, { diet: "VEGETARIAN", allergens: [] });
    expect(r.allowed).toBe(true);
  });
  it("allows dish with unrelated allergens", () => {
    const r = evaluateDishSafety({ ...base, allergens: ["dairy"] }, { diet: "VEGETARIAN", allergens: ["peanuts"] });
    expect(r.allowed).toBe(true);
  });
});

describe("diets", () => {
  it("vegetarian blocks nonveg and egg", () => {
    expect(evaluateDishSafety({ ...base, dietType: "nonveg" }, { diet: "VEGETARIAN", allergens: [] }).allowed).toBe(false);
    expect(evaluateDishSafety({ ...base, dietType: "egg" }, { diet: "VEGETARIAN", allergens: [] }).allowed).toBe(false);
  });
  it("eggetarian allows egg, blocks meat", () => {
    expect(evaluateDishSafety({ ...base, dietType: "egg" }, { diet: "EGGETARIAN", allergens: [] }).allowed).toBe(true);
    expect(evaluateDishSafety({ ...base, dietType: "nonveg" }, { diet: "EGGETARIAN", allergens: [] }).allowed).toBe(false);
  });
  it("jain requires explicit jain-friendly", () => {
    expect(evaluateDishSafety({ ...base, jainFriendly: false }, { diet: "JAIN", allergens: [] }).allowed).toBe(false);
    expect(evaluateDishSafety({ ...base, jainFriendly: null }, { diet: "JAIN", allergens: [] }).allowed).toBe(false);
    expect(evaluateDishSafety(base, { diet: "JAIN", allergens: [] }).allowed).toBe(true);
  });
  it("unknown classification blocks vegetarian", () => {
    expect(evaluateDishSafety({ ...base, dietType: null }, { diet: "VEGETARIAN", allergens: [] }).allowed).toBe(false);
  });
  it("nonveg allows anything without allergen conflict", () => {
    expect(evaluateDishSafety({ ...base, dietType: "nonveg" }, { diet: "NON_VEGETARIAN", allergens: [] }).allowed).toBe(true);
  });
});
