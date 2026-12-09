/** Text helpers shared by features (moderation and library). Pure: no framework or database imports. */
import { createHash } from "crypto";

/**
 * Strips control, zero-width (U+200B..U+200F, U+FEFF) and bidi-override (U+202A..U+202E, U+2066..U+2069)
 * characters and collapses whitespace.
 */
export function cleanText(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Stable duplicate key: lower-cased letters and digits only. */
export function dedupeKey(text: string): string {
  const norm = cleanText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
  return createHash("sha256").update(norm).digest("hex").slice(0, 32);
}
