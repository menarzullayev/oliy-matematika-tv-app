/**
 * L2-2 in-process domain tests (certificates code helpers). Import the source (.ts) so coverage measures them.
 * C1 imports the current paths; the move commit repoints them to domain/ (same assertions).
 */
import { expect, test } from "vitest";
import { generateCode, isValidCodeFormat, verifyUrl } from "../src/certificates/domain/code.ts";

test("certificates: generateCode gives MP- plus 8 allowed characters, deterministic for a fixed rng", () => {
  expect(generateCode(() => 0)).toBe("MP-22222222");
  const code = generateCode();
  expect(code).toMatch(/^MP-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/);
  expect(isValidCodeFormat(code)).toBe(true);
});

test("certificates: isValidCodeFormat rejects wrong prefix, length and ambiguous characters", () => {
  expect(isValidCodeFormat("MP-22222222")).toBe(true);
  expect(isValidCodeFormat("mp-22222222")).toBe(false);
  expect(isValidCodeFormat("MP-2222222")).toBe(false);
  expect(isValidCodeFormat("MP-222222222")).toBe(false);
  expect(isValidCodeFormat("MP-0OIL1111")).toBe(false); // 0, O, I, L, 1 are not in the alphabet
  expect(isValidCodeFormat(12)).toBe(false);
});

test("certificates: verifyUrl joins the base without a trailing slash and encodes the code", () => {
  expect(verifyUrl("MP-22222222", "https://x.uz/")).toBe(
    "https://x.uz/certificates/MP-22222222/verify",
  );
  expect(verifyUrl("MP-22222222", "https://x.uz")).toBe(
    "https://x.uz/certificates/MP-22222222/verify",
  );
  expect(verifyUrl("a b", "")).toBe("/certificates/a%20b/verify");
});
