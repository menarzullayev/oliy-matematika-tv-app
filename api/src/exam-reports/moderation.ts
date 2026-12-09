/**
 * Post-exam question collection and moderation — pure logic (REQ-005 / FEAT-005, DEC-007).
 * Decision: NO automatic publishing in the MVP — every entry is reviewed by a human (admin).
 * Legal/reputational risk (DEC-007): a published entry can be withdrawn at any time (takedown),
 * the public view never exposes the submitter, and the reviewer is stored for audit.
 */
import { createHash } from "crypto";

export type ReportStatus = "pending" | "approved" | "rejected" | "taken_down";
export const REPORT_STATUSES: readonly ReportStatus[] = [
  "pending",
  "approved",
  "rejected",
  "taken_down",
];
export const MIN_TEXT = 15;
export const MAX_TEXT = 2000;

/** pending -> approved|rejected; approved -> taken_down; the rest are terminal. */
export const REPORT_TRANSITIONS: Record<ReportStatus, ReportStatus[]> = {
  pending: ["approved", "rejected"],
  approved: ["taken_down"],
  rejected: [],
  taken_down: [],
};

export function canReview(from: string, to: string): boolean {
  const a = REPORT_TRANSITIONS[from as ReportStatus];
  return !!a && (a as string[]).includes(to);
}

/** Strips control / zero-width / bidi-override characters and collapses whitespace. */
export function cleanText(s: string): string {
  return (
    s
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/** Stable duplicate key: lower-cased letters and digits only. */
export function dedupeKey(text: string): string {
  const norm = cleanText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
  return createHash("sha256").update(norm).digest("hex").slice(0, 32);
}

export interface ReportInput {
  examName?: unknown;
  text?: unknown;
}

export function validateReport(
  i: ReportInput,
): { ok: true; examName: string; text: string } | { ok: false; error: string } {
  if (typeof i.text !== "string") return { ok: false, error: "text: matn kerak" };
  if (typeof i.examName !== "string") return { ok: false, error: "examName: matn kerak" };
  const text = cleanText(i.text);
  const examName = cleanText(i.examName).replace(/\n/g, " ");
  if (examName.length < 2 || examName.length > 80)
    return { ok: false, error: "examName: 2..80 belgi" };
  if (text.length < MIN_TEXT) return { ok: false, error: `text: kamida ${MIN_TEXT} belgi` };
  if (text.length > MAX_TEXT) return { ok: false, error: `text: ko'pi bilan ${MAX_TEXT} belgi` };
  return { ok: true, examName, text };
}
