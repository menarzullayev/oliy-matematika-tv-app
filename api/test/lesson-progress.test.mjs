import { test } from "vitest";
import assert from "node:assert";
import { computeProgress } from "../dist/courses/domain/progress.js";

test("computeProgress: 1/2 = 50%", () => {
  assert.equal(computeProgress(1, 2), 50);
});
test("computeProgress: 0/0 = 0 (bo'linmaydi)", () => {
  assert.equal(computeProgress(0, 0), 0);
});
test("computeProgress: 0/5 = 0 (hech biri tugatilmagan)", () => {
  assert.equal(computeProgress(0, 5), 0);
});
test("computeProgress: 5/5 = 100% (hammasi tugatildi)", () => {
  assert.equal(computeProgress(5, 5), 100);
});
test("computeProgress: yaxlitlash 1/3 = 33%", () => {
  assert.equal(computeProgress(1, 3), 33);
});
test("computeProgress: yaxlitlash 2/3 = 67%", () => {
  assert.equal(computeProgress(2, 3), 67);
});
