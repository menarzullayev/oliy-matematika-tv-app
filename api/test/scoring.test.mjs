import { test } from "vitest";
import assert from "node:assert";
import { computeScore } from "../dist/tests/domain/scoring.js";

test("computeScore: 1/2 = 50%", () => {
  assert.equal(computeScore(1, 2), 50);
});
test("computeScore: 0/0 = 0 (bo'linmaydi)", () => {
  assert.equal(computeScore(0, 0), 0);
});
test("computeScore: 3/3 = 100%", () => {
  assert.equal(computeScore(3, 3), 100);
});
test("computeScore: yaxlitlash 1/3 = 33%", () => {
  assert.equal(computeScore(1, 3), 33);
});
