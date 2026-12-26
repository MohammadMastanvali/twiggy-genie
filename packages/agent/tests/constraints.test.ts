import { describe, expect, it } from "vitest";
import { updateStated } from "../src/constraints.js";

const stated = (text: string) => updateStated({ avoidAllergens: [] }, text);

describe("constraints the user stated", () => {
  it.each([
    ["I'm allergic to peanuts and soy", ["peanuts", "soy"]],
    ["no dairy, gluten or eggs please", ["dairy", "gluten", "eggs"]],
    ["peanut and dairy free dinner", ["peanut", "dairy"]],
    ["egg fried rice please", []],
  ])("%s", (text, allergens) => expect(stated(text).avoidAllergens).toEqual(allergens));

  it("reads a budget written with a comma", () => expect(stated("dinner under ₹2,000").budget).toBe(2000));
  it("keeps time and money apart", () => expect(stated("under 300 in 30 minutes")).toMatchObject({ budget: 300, maxEtaMinutes: 30 }));
});
