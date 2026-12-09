/** Auth pure functions, pinned before the move: hex digest compare, refresh decision, refresh expiry. */
import { expect, test } from "vitest";
import { hashMatches } from "../src/auth/domain/initdata.ts";
import { evaluateRefresh, refreshExpiry } from "../src/auth/domain/refresh-rotation.ts";

const HEX = "ab".repeat(32);

test("hashMatches: equal digests match (any hex case); other input does not", () => {
  expect(hashMatches(HEX, HEX)).toBe(true);
  expect(hashMatches(HEX, HEX.toUpperCase())).toBe(true);
  expect(hashMatches(HEX, "cd".repeat(32))).toBe(false);
  expect(hashMatches(HEX, "ab".repeat(31))).toBe(false); // length differs
  expect(hashMatches(HEX, "zz".repeat(32))).toBe(false); // not hex
  expect(hashMatches(HEX, "")).toBe(false);
});

test("evaluateRefresh: missing, revoked and expired tokens are refused; a live one is accepted", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const future = new Date(now.getTime() + 60_000);
  expect(evaluateRefresh(null, now)).toEqual({ ok: false, reason: "not_found" });
  expect(evaluateRefresh({ revokedAt: now, expiresAt: future }, now)).toEqual({
    ok: false,
    reason: "revoked",
  });
  expect(evaluateRefresh({ revokedAt: null, expiresAt: now }, now)).toEqual({
    ok: false,
    reason: "expired",
  });
  expect(evaluateRefresh({ revokedAt: null, expiresAt: future }, now)).toEqual({ ok: true });
});

test("refreshExpiry: adds the TTL in seconds to now", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  expect(refreshExpiry(3600, now).getTime()).toBe(now.getTime() + 3_600_000);
});
