export type OrderStatusName = "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";

/** PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED */
export const ORDER_FLOW: readonly OrderStatusName[] = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
/** Customer may cancel only before the kitchen starts preparing. */
export const CANCELLABLE: readonly OrderStatusName[] = ["PLACED", "ACCEPTED"];

export function nextStatus(s: OrderStatusName): OrderStatusName | null {
  const i = ORDER_FLOW.indexOf(s);
  return i >= 0 && i < ORDER_FLOW.length - 1 ? (ORDER_FLOW[i + 1] as OrderStatusName) : null;
}
export function canTransition(from: OrderStatusName, to: OrderStatusName): boolean {
  if (to === "CANCELLED") return CANCELLABLE.includes(from);
  return nextStatus(from) === to;
}
export function isTerminal(s: OrderStatusName): boolean {
  return s === "DELIVERED" || s === "CANCELLED";
}
