/**
 * L2-3 in-process domain tests (simulator scoring). Import the source (.ts) so coverage measures them.
 * C1 imports the current path; the move commit repoints it to domain/ (same assertions).
 */
import { expect, test } from "vitest";
import {
  applyEffects,
  computeArchetype,
  computeRank,
  computeScoreFromStats,
  initStats,
  pickI18n,
} from "../src/simulator/domain/scoring.ts";

const STATS = [
  { key: "empathy", label: "Empatiya", initial: 50 },
  { key: "discipline", label: "Intizom", initial: 30 },
];
const RANKS = [
  { min: 0, name: "Boshlovchi", emoji: "🌱" },
  { min: 100, name: "Tajribali", emoji: "⭐" },
  { min: 150, name: "Usta", emoji: "🏆" },
];

test("simulator: initStats takes the initial value of each stat", () => {
  expect(initStats(STATS)).toEqual({ empathy: 50, discipline: 30 });
});

test("simulator: applyEffects adds deltas, ignores unknown keys and does not mutate its input", () => {
  const current = { empathy: 50, discipline: 30 };
  expect(applyEffects(current, { empathy: 10, nope: 99 })).toEqual({ empathy: 60, discipline: 30 });
  expect(current).toEqual({ empathy: 50, discipline: 30 });
});

test("simulator: computeScoreFromStats sums the numeric stats", () => {
  expect(computeScoreFromStats({ empathy: 60, discipline: 25 })).toBe(85);
});

test("simulator: computeRank picks the highest threshold not above the score; null when none", () => {
  expect(computeRank(85, RANKS)?.name).toBe("Boshlovchi");
  expect(computeRank(100, RANKS)?.name).toBe("Tajribali");
  expect(computeRank(200, RANKS)?.name).toBe("Usta");
  expect(computeRank(50, [])).toBeNull();
  expect(computeRank(-1, [{ min: 0, name: "x" }])).toBeNull();
});

test("simulator: computeArchetype is null without archetypes and picks the dominant trait otherwise", () => {
  expect(computeArchetype({ empathy: 1 }, [])).toBeNull();
  const archetypes = [{ key: "a", name: "A", emoji: "", desc: "", strengths: "", growth: "" }];
  expect(computeArchetype({ empathy: 1 }, archetypes)?.key).toBe("a");
});

test("simulator: pickI18n returns the string as it is, or the language of an i18n object", () => {
  expect(pickI18n("Matn", "ru")).toBe("Matn");
  expect(pickI18n({ uz: "Salom", ru: "Привет" }, "ru")).toBe("Привет");
});
