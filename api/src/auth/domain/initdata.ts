import { timingSafeEqual } from "crypto";

/** Constant-time compare of two hex digests; false on bad length or non-hex input. */
export function hashMatches(computedHex: string, givenHex: string): boolean {
  if (!/^[0-9a-f]+$/i.test(givenHex) || givenHex.length !== computedHex.length) return false;
  const a = Buffer.from(computedHex, "hex");
  const b = Buffer.from(givenHex, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
