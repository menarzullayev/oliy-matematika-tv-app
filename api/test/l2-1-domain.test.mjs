/**
 * L2-1 in-process domain tests (exam-reports, brand, courses). They import the source (.ts) so coverage measures them.
 * C1 imports the current paths; the move commit repoints the imports to domain/ (same assertions).
 */
import { expect, test } from "vitest";
import {
  canReview,
  validateReport,
  REPORT_TRANSITIONS,
} from "../src/exam-reports/domain/moderation.ts";
import { normalizeHandle, verifyHandle } from "../src/brand/domain/brand.ts";
import { computeProgress } from "../src/courses/domain/progress.ts";

test("exam-reports: canReview follows the transition table", () => {
  expect(canReview("pending", "approved")).toBe(true);
  expect(canReview("pending", "rejected")).toBe(true);
  expect(canReview("approved", "taken_down")).toBe(true);
  expect(canReview("pending", "taken_down")).toBe(false);
  expect(canReview("rejected", "approved")).toBe(false);
  expect(canReview("taken_down", "approved")).toBe(false);
  expect(canReview("x", "approved")).toBe(false);
  expect(Object.keys(REPORT_TRANSITIONS).sort()).toEqual([
    "approved",
    "pending",
    "rejected",
    "taken_down",
  ]);
});

test("exam-reports: validateReport bounds and types", () => {
  expect(validateReport({ examName: "Milliy", text: "kamida o'n besh belgi matn" }).ok).toBe(true);
  for (const bad of [
    { examName: "M", text: "kamida o'n besh belgi matn" },
    { examName: "Milliy", text: "qisqa" },
    { examName: "Milliy", text: "x".repeat(2001) },
    { examName: 5, text: "kamida o'n besh belgi matn" },
    {},
  ]) {
    expect(validateReport(bad).ok).toBe(false);
  }
});

test("brand: normalizeHandle accepts link forms and rejects unsafe input", () => {
  expect(normalizeHandle("@OliyMatematikaTV")).toBe("oliymatematikatv");
  expect(normalizeHandle("https://t.me/OliyMatematikaTV?start=x")).toBe("oliymatematikatv");
  expect(normalizeHandle("abc")).toBeNull();
  expect(normalizeHandle("OliyMatеmatikaTV")).toBeNull(); // cyrillic е
  expect(normalizeHandle("https://evil.com/OliyMatematikaTV")).toBeNull();
  expect(normalizeHandle(5)).toBeNull();
});

test("brand: verifyHandle returns official only for active assets", () => {
  const assets = [
    { handle: "oliymatematikatv", kind: "channel", title: "Oliy Matematika TV", active: true },
    { handle: "oldbot", kind: "bot", title: "Old", active: false },
  ];
  expect(verifyHandle("@OliyMatematikaTV", assets)).toEqual({
    status: "official",
    kind: "channel",
    title: "Oliy Matematika TV",
  });
  expect(verifyHandle("@OliyMatematikaTV_", assets)).toEqual({ status: "not_listed" });
  expect(verifyHandle("@oldbot", assets)).toEqual({ status: "not_listed" });
  expect(verifyHandle("???", assets)).toEqual({ status: "invalid" });
});

test("courses: computeProgress rounds and handles an empty course", () => {
  expect(computeProgress(1, 2)).toBe(50);
  expect(computeProgress(0, 0)).toBe(0);
  expect(computeProgress(0, 5)).toBe(0);
  expect(computeProgress(1, 3)).toBe(33);
  expect(computeProgress(2, 3)).toBe(67);
  expect(computeProgress(5, 5)).toBe(100);
});
