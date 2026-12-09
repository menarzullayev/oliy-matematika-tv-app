import { test } from "vitest";
import assert from "node:assert";
import {
  initStats,
  applyEffects,
  computeScoreFromStats,
  computeRank,
} from "../dist/simulator/domain/scoring.js";

const STATS = [
  { key: "empathy", label: "Empatiya", initial: 50 },
  { key: "discipline", label: "Intizom", initial: 30 },
];

const RANKS = [
  { min: 0, name: "Boshlovchi", emoji: "🌱" },
  { min: 100, name: "Tajribali", emoji: "⭐" },
  { min: 150, name: "Usta", emoji: "🏆" },
];

test("initStats: boshlang'ich qiymatlar {key: initial}", () => {
  assert.deepEqual(initStats(STATS), { empathy: 50, discipline: 30 });
});

test("applyEffects: delta qo'shiladi", () => {
  const next = applyEffects({ empathy: 50, discipline: 30 }, { empathy: 10, discipline: -5 });
  assert.deepEqual(next, { empathy: 60, discipline: 25 });
});

test("applyEffects: noma'lum stat kaliti e'tiborsiz qoldiriladi", () => {
  const next = applyEffects({ empathy: 50 }, { empathy: 5, unknown: 99 });
  assert.deepEqual(next, { empathy: 55 });
});

test("applyEffects: joriy statlarni o'zgartirmaydi (immutable)", () => {
  const cur = { empathy: 50 };
  applyEffects(cur, { empathy: 10 });
  assert.equal(cur.empathy, 50);
});

test("computeScoreFromStats: statlar yig'indisi", () => {
  assert.equal(computeScoreFromStats({ empathy: 60, discipline: 25 }), 85);
});

test("computeRank: 85 ball → Boshlovchi (eng past chegara)", () => {
  assert.equal(computeRank(85, RANKS)?.name, "Boshlovchi");
});

test("computeRank: 120 ball → Tajribali", () => {
  assert.equal(computeRank(120, RANKS)?.name, "Tajribali");
});

test("computeRank: 200 ball → Usta (eng yuqori mos chegara)", () => {
  assert.equal(computeRank(200, RANKS)?.name, "Usta");
});

test("computeRank: chegara yo'q → null", () => {
  assert.equal(computeRank(50, [{ min: 100, name: "X" }]), null);
});

test("computeRank: bo'sh ranks → null", () => {
  assert.equal(computeRank(50, []), null);
});
