import { haversineKm, type LatLng } from "./eta.js";

export const CITY_CENTERS: Record<string, LatLng> = {
  hyderabad: { lat: 17.385, lng: 78.4867 }, bengaluru: { lat: 12.9716, lng: 77.5946 }, bangalore: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 }, delhi: { lat: 28.6139, lng: 77.209 }, chennai: { lat: 13.0827, lng: 80.2707 },
  pune: { lat: 18.5204, lng: 73.8567 }, kolkata: { lat: 22.5726, lng: 88.3639 }, ahmedabad: { lat: 23.0225, lng: 72.5714 },
  jaipur: { lat: 26.9124, lng: 75.7873 }, kochi: { lat: 9.9312, lng: 76.2673 },
};
/** Used only when either endpoint has no coordinates; the result is flagged as estimated. */
export const FALLBACK_DISTANCE_KM = 8;

export function resolveLocation(p: { lat?: number | null; lng?: number | null; city?: string | null }): LatLng | null {
  if (p.lat != null && p.lng != null) return { lat: p.lat, lng: p.lng };
  return (p.city && CITY_CENTERS[p.city.trim().toLowerCase()]) || null;
}

export function deliveryDistance(
  restaurant: { lat?: number | null; lng?: number | null; city?: string | null },
  user: { deliveryLat?: number | null; deliveryLng?: number | null; city?: string | null },
): { km: number; estimated: boolean } {
  const a = resolveLocation(restaurant);
  const b = resolveLocation({ lat: user.deliveryLat, lng: user.deliveryLng, city: user.city });
  if (!a || !b) return { km: FALLBACK_DISTANCE_KM, estimated: true };
  return { km: Math.round(haversineKm(a, b) * 100) / 100, estimated: false };
}
