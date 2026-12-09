import { test } from "vitest";
import assert from "node:assert";
import { evaluateRefresh, refreshExpiry } from "../dist/auth/domain/refresh-rotation.js";

const now = new Date("2026-07-07T10:00:00Z");
const future = new Date("2026-08-07T10:00:00Z");
const past = new Date("2026-06-07T10:00:00Z");

// ─────────────── evaluateRefresh ───────────────
test("evaluateRefresh: haqiqiy token (bekor qilinmagan, eskirmagan) → ok", () => {
  const d = evaluateRefresh({ revokedAt: null, expiresAt: future }, now);
  assert.equal(d.ok, true);
});

test("evaluateRefresh: DB'da yo'q (jti topilmadi) → rad, not_found (reuse/soxta)", () => {
  const d = evaluateRefresh(null, now);
  assert.equal(d.ok, false);
  assert.equal(d.reason, "not_found");
});

test("evaluateRefresh: bekor qilingan token qayta ishlatilsa → rad, revoked", () => {
  const d = evaluateRefresh({ revokedAt: past, expiresAt: future }, now);
  assert.equal(d.ok, false);
  assert.equal(d.reason, "revoked");
});

test("evaluateRefresh: eskirgan token → rad, expired", () => {
  const d = evaluateRefresh({ revokedAt: null, expiresAt: past }, now);
  assert.equal(d.ok, false);
  assert.equal(d.reason, "expired");
});

test("evaluateRefresh: aynan expiry lahzasida → rad (expired, <=)", () => {
  const d = evaluateRefresh({ revokedAt: null, expiresAt: now }, now);
  assert.equal(d.ok, false);
  assert.equal(d.reason, "expired");
});

test("evaluateRefresh: rotatsiya senariysi — eski token ishlatilgach bekor bo'ladi, qayta urinish rad", () => {
  // 1) Yangi berilgan token — ok.
  const fresh = { revokedAt: null, expiresAt: future };
  assert.equal(evaluateRefresh(fresh, now).ok, true);
  // 2) refresh chaqirilgach servis uni bekor qiladi → holat o'zgaradi.
  const rotated = { revokedAt: now, expiresAt: future };
  // 3) o'sha eski tokenni QAYTA ishlatishga urinish → revoked.
  const reuse = evaluateRefresh(rotated, now);
  assert.equal(reuse.ok, false);
  assert.equal(reuse.reason, "revoked");
});

// ─────────────── refreshExpiry ───────────────
test("refreshExpiry: ttl soniyani ms bilan qo'shadi", () => {
  const exp = refreshExpiry(3600, now);
  assert.equal(exp.getTime(), now.getTime() + 3600 * 1000);
});

test("refreshExpiry: 30 kun (default TTL)", () => {
  const exp = refreshExpiry(2592000, now);
  assert.equal(exp.getTime() - now.getTime(), 2592000 * 1000);
});
