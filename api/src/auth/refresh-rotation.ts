/**
 * Refresh token rotatsiyasi — sof qaror funksiyalari (test qilinadigan) [MP-088, ADR-0030].
 *
 * Har refresh JWT bir `jti` (RefreshToken jadval qatori id'si) bilan bog'lanadi.
 * `POST /auth/refresh`:
 *   1) taqdim etilgan token holatini tekshiradi (mavjud? bekor qilinmagan? eskirmagan?),
 *   2) qabul qilinsa — eskisini bekor qiladi va YANGI token beradi (rotatsiya),
 *   3) bekor qilingan/mavjud bo'lmagan token bilan kelsa — RAD etadi (reuse detection).
 *
 * Bu yerda IO yo'q — faqat holatdan qarorga sof funksiya. AuthService uni
 * DB natijalari bilan chaqiradi.
 */

/** Saqlangan refresh token qatorining holatga oid minimal kesimi. */
export interface StoredTokenState {
  revokedAt: Date | null;
  expiresAt: Date;
}

export type RotationDecision =
  { ok: true } | { ok: false; reason: "not_found" | "revoked" | "expired" };

/**
 * Taqdim etilgan refresh tokenni qabul qilish/rad etish qarori.
 * `stored` null bo'lsa (jti DB'da yo'q) → `not_found` (reuse/soxta).
 */
export function evaluateRefresh(
  stored: StoredTokenState | null,
  now: Date = new Date(),
): RotationDecision {
  if (!stored) return { ok: false, reason: "not_found" };
  if (stored.revokedAt !== null) return { ok: false, reason: "revoked" };
  if (stored.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: "expired" };
  return { ok: true };
}

/** Refresh token amal qilish muddati (ms) — `now`dan `ttlSeconds` keyin. */
export function refreshExpiry(ttlSeconds: number, now: Date = new Date()): Date {
  return new Date(now.getTime() + ttlSeconds * 1000);
}
