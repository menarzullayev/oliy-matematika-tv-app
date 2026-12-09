/**
 * L2-5 in-process domain tests (tests scoring). Import the source (.ts) so coverage measures them.
 * C1 imports the current path; the move commit repoints it to domain/ (same assertions).
 */
import { expect, test } from "vitest";
import { computeScore } from "../src/tests/domain/scoring.ts";

test("tests: computeScore rounds the percentage and returns 0 for an empty test", () => {
  expect(computeScore(1, 2)).toBe(50);
  expect(computeScore(2, 3)).toBe(67);
  expect(computeScore(1, 3)).toBe(33);
  expect(computeScore(3, 3)).toBe(100);
  expect(computeScore(0, 0)).toBe(0);
  expect(computeScore(0, 5)).toBe(0);
});
