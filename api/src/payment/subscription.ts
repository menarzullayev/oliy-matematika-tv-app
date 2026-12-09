/**
 * Obuna (Subscription) hisoblari — sof funksiyalar (test qilinadigan).
 * Muddat: tarifga bog'liq kunlar; mavjud faol obunani UZAYTIRADI (yangi boshlamaydi).
 */

/** Bir oy = 30 kun (ms). */
const DAY_MS = 24 * 60 * 60 * 1000;

/** Tarif → obuna muddati (kun). */
export const TIER_DAYS: Record<string, number> = {
  standart: 30,
  pro: 30,
};

/**
 * Yangi tugash sanasini hisoblaydi. Agar `currentExpiry` kelajakda (faol) bo'lsa —
 * o'shandan davom etadi (uzaytirish); aks holda `now` dan boshlanadi.
 */
export function computeExpiry(
  tier: string,
  now: number = Date.now(),
  currentExpiry: number | null = null,
): number {
  const days = TIER_DAYS[tier] ?? 30;
  const base = currentExpiry !== null && currentExpiry > now ? currentExpiry : now;
  return base + days * DAY_MS;
}

/** Obuna faolmi? — muddat mavjud va hozirgi vaqtdan keyin. */
export function isSubscriptionActive(expiresAt: number | null, now: number = Date.now()): boolean {
  if (expiresAt === null) return false;
  return expiresAt > now;
}

/** Referral mukofoti (premium-kun) qo'shilgan yangi muddat. */
export function extendByDays(
  expiresAt: number | null,
  days: number,
  now: number = Date.now(),
): number {
  const base = expiresAt !== null && expiresAt > now ? expiresAt : now;
  return base + Math.max(0, days) * DAY_MS;
}
