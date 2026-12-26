import { describe, it, expect } from "vitest";
import { haversineKm, computeEtaMinutes, travelMinutes, canMeetEta, computeTotals, deliveryFee } from "../src/index.js";

describe("eta", () => {
  it("haversine of identical points is 0", () => {
    expect(haversineKm({ lat: 17.4, lng: 78.4 }, { lat: 17.4, lng: 78.4 })).toBe(0);
  });
  it("haversine ~ known distance (Hyderabad -> Secunderabad ~ 8-10 km)", () => {
    const d = haversineKm({ lat: 17.385, lng: 78.4867 }, { lat: 17.4399, lng: 78.4983 });
    expect(d).toBeGreaterThan(5);
    expect(d).toBeLessThan(10);
  });
  it("travel time rounds up at 20 km/h", () => {
    expect(travelMinutes(5)).toBe(15);
    expect(travelMinutes(5.1)).toBe(16);
  });
  it("ETA = prep + travel", () => {
    expect(computeEtaMinutes(20, 5)).toBe(35);
  });
  it("does not claim delivery within an unmeetable window", () => {
    expect(canMeetEta(20, 5, 30)).toBe(false);
    expect(canMeetEta(20, 5, 35)).toBe(true);
  });
});

describe("pricing", () => {
  it("computes totals with tax and delivery", () => {
    const t = computeTotals([{ unitPrice: 200, quantity: 2 }], 3);
    expect(t.subtotal).toBe(400);
    expect(t.tax).toBe(20);
    expect(t.deliveryFee).toBe(deliveryFee(3));
    expect(t.total).toBe(400 + 20 + deliveryFee(3));
    expect(t.requiresHighValueApproval).toBe(false);
  });
  it("flags >2000 as needing extra approval", () => {
    expect(computeTotals([{ unitPrice: 2000, quantity: 1 }], 1).requiresHighValueApproval).toBe(true);
  });
  it("empty cart has no delivery fee", () => {
    expect(computeTotals([], 5).total).toBe(0);
  });
});
