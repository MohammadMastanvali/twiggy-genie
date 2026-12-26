import { prisma } from "@twiggy/database";
import { nextStatus, type OrderStatusName } from "@twiggy/shared";
import { clock } from "./clock.js";

/**
 * Advances each in-flight order by at most one state when `stepSeconds` have elapsed since its last event.
 * Uses an optimistic `status = current` guard so concurrent ticks never skip or double-advance a state.
 */
export async function advanceOrders(stepSeconds: number): Promise<number> {
  const now = clock.now();
  const open = await prisma.order.findMany({
    where: { status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] } },
    include: { events: { orderBy: { at: "desc" }, take: 1 } },
    take: 500,
  });
  let advanced = 0;
  for (const o of open) {
    const last = o.events[0]?.at ?? o.placedAt;
    if (now.getTime() - last.getTime() < stepSeconds * 1000) continue;
    const to = nextStatus(o.status as OrderStatusName);
    if (!to) continue;
    const r = await prisma.order.updateMany({ where: { id: o.id, status: o.status }, data: { status: to } });
    if (r.count === 1) { await prisma.orderStatusEvent.create({ data: { orderId: o.id, status: to, at: now } }); advanced++; }
  }
  return advanced;
}

export function startSimulator(stepSeconds = Number(process.env.SIM_STEP_SECONDS ?? 20), tickMs = 5000): () => void {
  const t = setInterval(() => { advanceOrders(stepSeconds).catch((e) => console.error("simulator tick failed", e)); }, tickMs);
  return () => clearInterval(t);
}
