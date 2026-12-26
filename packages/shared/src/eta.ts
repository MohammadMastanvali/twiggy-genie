/** Deterministic distance / ETA / pricing maths. Pure functions, easy to test. */

export interface LatLng { lat: number; lng: number }

export const AVG_SPEED_KMPH = 20;

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Travel minutes, rounded UP so we never over-promise. */
export function travelMinutes(distanceKm: number, speedKmph = AVG_SPEED_KMPH): number {
  return Math.ceil((distanceKm / speedKmph) * 60);
}

/** ETA = preparation time + distance-based travel time. */
export function computeEtaMinutes(prepMinutes: number, distanceKm: number): number {
  return Math.ceil(prepMinutes) + travelMinutes(distanceKm);
}

export function canMeetEta(prepMinutes: number, distanceKm: number, requestedMinutes: number): boolean {
  return computeEtaMinutes(prepMinutes, distanceKm) <= requestedMinutes;
}

// ---------------- pricing ----------------
export const TAX_RATE = 0.05;
export const BASE_DELIVERY_FEE = 20;
export const PER_KM_FEE = 6;
export const APPROVAL_THRESHOLD = 2000;

export function deliveryFee(distanceKm: number): number {
  return Math.round(BASE_DELIVERY_FEE + PER_KM_FEE * distanceKm);
}

export interface PriceLine { unitPrice: number; quantity: number }

export interface Totals {
  subtotal: number;
  tax: number;
  deliveryFee: number;
  total: number;
  requiresHighValueApproval: boolean;
}

/** Money is summed in integer paise, so no binary floating-point error can build up. */
export function computeTotals(lines: PriceLine[], distanceKm: number): Totals {
  const paise = (rupees: number) => Math.round(rupees * 100);
  const subtotal = lines.reduce((s, l) => s + paise(l.unitPrice) * l.quantity, 0);
  const tax = Math.round(subtotal * TAX_RATE);
  const fee = lines.length ? paise(deliveryFee(distanceKm)) : 0;
  const total = subtotal + tax + fee;
  return { subtotal: subtotal / 100, tax: tax / 100, deliveryFee: fee / 100, total: total / 100, requiresHighValueApproval: total > paise(APPROVAL_THRESHOLD) };
}
