/**
 * Signed URL token — sof funksiyalar (test qilinadigan).
 * HMAC(fileId + "." + userId + "." + expiry, secret) → yuklab olish tokeni.
 *
 * Token FOYDALANUVCHIGA bog'langan: bir kishiga berilgan URL boshqasiga ishlamaydi
 * (URL Telegram'da uzatilsa ham). Tier/demo gate ham server tomonda qayta qo'llanadi
 * (defense-in-depth) [ADR-0027, docs/08-technical-spec §10].
 */
import { createHmac, timingSafeEqual } from "crypto";

/** Imzo qismini (base64url HMAC-SHA256) hisoblaydi — `fileId.userId.expiry` ustidan. */
export function signPayload(
  fileId: string,
  userId: string,
  expiry: number,
  secret: string,
): string {
  return createHmac("sha256", secret).update(`${fileId}.${userId}.${expiry}`).digest("base64url");
}

/**
 * Yuklab olish tokeni: `<expiry>.<sig>` (base64url imzo). `ttlSec` — amal muddati
 * (soniya). `now` deterministik test uchun kiritiladi (default Date.now()).
 */
export function makeToken(
  fileId: string,
  userId: string,
  secret: string,
  ttlSec: number,
  now: number = Date.now(),
): string {
  const expiry = Math.floor(now / 1000) + Math.max(1, Math.floor(ttlSec));
  const sig = signPayload(fileId, userId, expiry, secret);
  return `${expiry}.${sig}`;
}

/**
 * Tokenni tekshiradi: format, imzo (constant-time) va muddat. `now` deterministik
 * test uchun. Qaytadi: true (haqiqiy, o'sha foydalanuvchi uchun va amal qilyapti) yoki false.
 */
export function verifyToken(
  fileId: string,
  userId: string,
  token: string,
  secret: string,
  now: number = Date.now(),
): boolean {
  if (typeof token !== "string" || typeof userId !== "string" || !userId) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const expiryStr = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expiry = Number(expiryStr);
  if (!Number.isFinite(expiry) || !sig) return false;
  const expected = signPayload(fileId, userId, expiry, secret);
  // Uzunliklar teng bo'lmasa constant-time solishtirish xato beradi — oldindan tekshir.
  if (sig.length !== expected.length) return false;
  const ok = timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  if (!ok) return false;
  // Muddat: expiry (soniya) hozirgi vaqtdan katta bo'lishi kerak.
  return expiry > Math.floor(now / 1000);
}
