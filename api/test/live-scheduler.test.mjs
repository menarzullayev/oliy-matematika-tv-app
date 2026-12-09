import { test } from "vitest";
import assert from "node:assert";
import { shouldActivateNow, shouldFinishNow } from "../dist/live/domain/scheduler.js";

const base = { isActive: true, isDeleted: false };

// ─────────────── shouldActivateNow ───────────────
test("shouldActivateNow: vaqt aynan yetgan → true", () => {
  const now = new Date("2026-07-07T10:00:00Z");
  assert.equal(shouldActivateNow({ ...base, scheduledTime: now }, now), true);
});

test("shouldActivateNow: 5 daqiqa o'tgan (grace ichida) → true", () => {
  const scheduledTime = new Date("2026-07-07T10:00:00Z");
  const now = new Date("2026-07-07T10:05:00Z");
  assert.equal(shouldActivateNow({ ...base, scheduledTime }, now), true);
});

test("shouldActivateNow: kelajakdagi jadval (hali yetmagan) → false", () => {
  const scheduledTime = new Date("2026-07-07T10:10:00Z");
  const now = new Date("2026-07-07T10:00:00Z");
  assert.equal(shouldActivateNow({ ...base, scheduledTime }, now), false);
});

test("shouldActivateNow: grace oynasidan eskirgan (30 daqiqa) → false", () => {
  const scheduledTime = new Date("2026-07-07T10:00:00Z");
  const now = new Date("2026-07-07T10:30:00Z");
  assert.equal(shouldActivateNow({ ...base, scheduledTime }, now), false);
});

test("shouldActivateNow: scheduledTime yo'q → false", () => {
  const now = new Date("2026-07-07T10:00:00Z");
  assert.equal(shouldActivateNow({ ...base, scheduledTime: null }, now), false);
});

test("shouldActivateNow: faol emas → false", () => {
  const now = new Date("2026-07-07T10:00:00Z");
  assert.equal(shouldActivateNow({ ...base, isActive: false, scheduledTime: now }, now), false);
});

test("shouldActivateNow: o'chirilgan → false", () => {
  const now = new Date("2026-07-07T10:00:00Z");
  assert.equal(shouldActivateNow({ ...base, isDeleted: true, scheduledTime: now }, now), false);
});

test("shouldActivateNow: maxsus grace (60 daqiqa) bilan 40 daqiqa o'tgan → true", () => {
  const scheduledTime = new Date("2026-07-07T10:00:00Z");
  const now = new Date("2026-07-07T10:40:00Z");
  assert.equal(shouldActivateNow({ ...base, scheduledTime }, now, 60 * 60 * 1000), true);
});

// ─────────────── shouldFinishNow ───────────────
test("shouldFinishNow: davomiylik o'tmagan → false", () => {
  const startedAt = new Date("2026-07-07T10:00:00Z");
  const now = new Date("2026-07-07T10:10:00Z");
  assert.equal(shouldFinishNow(startedAt, now, 30 * 60 * 1000), false);
});

test("shouldFinishNow: davomiylik aynan yetgan → true", () => {
  const startedAt = new Date("2026-07-07T10:00:00Z");
  const now = new Date("2026-07-07T10:30:00Z");
  assert.equal(shouldFinishNow(startedAt, now, 30 * 60 * 1000), true);
});

test("shouldFinishNow: davomiylik o'tib ketgan → true", () => {
  const startedAt = new Date("2026-07-07T10:00:00Z");
  const now = new Date("2026-07-07T11:00:00Z");
  assert.equal(shouldFinishNow(startedAt, now, 30 * 60 * 1000), true);
});

test("shouldFinishNow: davomiylik 0 (vaqt chegarasi yo'q) → hech qachon false", () => {
  const startedAt = new Date("2026-07-07T10:00:00Z");
  const now = new Date("2026-07-08T10:00:00Z");
  assert.equal(shouldFinishNow(startedAt, now, 0), false);
});
