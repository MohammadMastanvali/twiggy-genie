/** Injectable clock so expiry / simulator behaviour is testable deterministically. */
export const clock = { now: (): Date => new Date() };
export const confirmationTtlSeconds = (): number => Number(process.env.CONFIRMATION_TTL_SECONDS ?? 300);
