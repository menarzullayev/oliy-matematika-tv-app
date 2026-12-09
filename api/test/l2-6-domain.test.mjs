/**
 * L2-6 in-process domain tests (live scoring and scheduler predicates). Import the source (.ts) so coverage measures them.
 * C1 imports the current paths; the move commit repoints them to domain/ (same assertions).
 */
import { expect, test } from "vitest";
import {
  duelWinner,
  pointsForAnswer,
  rankLeaderboard,
  scoreSelection,
} from "../src/live/domain/scoring.ts";
import { shouldActivateNow, shouldFinishNow } from "../src/live/domain/scheduler.ts";

test("live: pointsForAnswer gives the base points only for a correct answer", () => {
  expect(pointsForAnswer(true, 100)).toBe(100);
  expect(pointsForAnswer(false, 100)).toBe(0);
});

test("live: duelWinner compares the two scores", () => {
  expect(duelWinner(2, 1)).toBe("user1");
  expect(duelWinner(1, 2)).toBe("user2");
  expect(duelWinner(3, 3)).toBe("draw");
});

test("live: rankLeaderboard orders by score and numbers the rows", () => {
  const rows = rankLeaderboard([
    { userId: "a", fullName: "A", score: 10, isCompleted: false },
    { userId: "b", fullName: "B", score: 30, isCompleted: true },
  ]);
  expect(rows.map((r) => [r.userId, r.rank])).toEqual([
    ["b", 1],
    ["a", 2],
  ]);
});

test("live: scoreSelection accepts one correct single choice", () => {
  const res = scoreSelection("single_choice", "a", [
    { id: "a", isCorrect: true },
    { id: "b", isCorrect: false },
  ]);
  expect(res.valid).toBe(true);
  expect(res.isCorrect).toBe(true);
});

test("live: scheduler predicates activate at the scheduled time and finish after the duration", () => {
  const now = new Date("2026-01-01T10:00:00Z");
  expect(
    shouldActivateNow(
      { scheduledTime: new Date("2026-01-01T09:50:00Z"), isActive: true, isDeleted: false },
      now,
    ),
  ).toBe(true);
  expect(
    shouldActivateNow(
      { scheduledTime: new Date("2026-01-01T09:00:00Z"), isActive: true, isDeleted: false },
      now,
    ),
  ).toBe(false);
  expect(
    shouldActivateNow(
      { scheduledTime: new Date("2026-01-01T11:00:00Z"), isActive: true, isDeleted: false },
      now,
    ),
  ).toBe(false);
  expect(shouldFinishNow(new Date("2026-01-01T09:00:00Z"), now, 30 * 60_000)).toBe(true);
  expect(shouldFinishNow(new Date("2026-01-01T09:50:00Z"), now, 30 * 60_000)).toBe(false);
});
