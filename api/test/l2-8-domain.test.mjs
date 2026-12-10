/**
 * L2-8 in-process domain tests (user ranking, referral reward, weekly prize scoring). Import the source (.ts) for coverage.
 * C1 imports the current paths; the move commit repoints them to domain/ (same assertions).
 */
import { expect, test } from "vitest";
import { rankUsers, referralReward } from "../src/user/domain/ranking.ts";
import { blendedScore, tashkentWeek } from "../src/user/domain/weekly-scoring.ts";

test("user: rankUsers orders by score and numbers the rows", () => {
  const rows = rankUsers([
    { userId: "a", totalScore: 10 },
    { userId: "b", totalScore: 30 },
  ]);
  expect(rows.map((r) => [r.userId, r.rank])).toEqual([
    ["b", 1],
    ["a", 2],
  ]);
});

test("user: referralReward grows with the number of referrals", () => {
  expect(referralReward(0, 3)).toBeGreaterThanOrEqual(0);
  expect(referralReward(10, 3)).toBeGreaterThan(referralReward(1, 3));
});

test("user: blendedScore caps the referral part and combines it with test points", () => {
  const weights = { refWeight: 10, testWeight: 1, refCapWeekly: 2, testCapWeekly: 100 };
  const b = blendedScore(5, 3, weights);
  expect(b.refCapped).toBe(2);
  expect(b.score).toBe(b.refCapped * 10 + b.testPoints);
});

test("user: tashkentWeek returns a week that contains the given instant", () => {
  const at = Date.parse("2026-01-07T12:00:00Z");
  const w = tashkentWeek(at);
  expect(w.start.getTime()).toBeLessThanOrEqual(at);
  expect(w.end.getTime()).toBeGreaterThan(at);
});
