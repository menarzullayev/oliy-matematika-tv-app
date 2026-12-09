/** Obuna muddati hisobi — feature'lar orasida umumiy (shared/domain). */
const DAY_MS = 24 * 60 * 60 * 1000;

/** Referral mukofoti (premium-kun) qo'shilgan yangi muddat. */
export function extendByDays(
  expiresAt: number | null,
  days: number,
  now: number = Date.now(),
): number {
  const base = expiresAt !== null && expiresAt > now ? expiresAt : now;
  return base + Math.max(0, days) * DAY_MS;
}
