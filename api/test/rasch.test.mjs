import { test } from "vitest";
import assert from "node:assert";
import {
  itemDifficulty,
  calibrateItems,
  estimateAbility,
  weightedScore,
  gradeFor,
  scoreAttempt,
  DEFAULT_BANDS,
} from "../dist/rasch/domain/rasch.js";

const items = [
  { id: "e1", difficulty: -2 },
  { id: "e2", difficulty: -1 },
  { id: "m1", difficulty: 0 },
  { id: "h1", difficulty: 1 },
  { id: "h2", difficulty: 2 },
];
const resp = (ids, all = items) => all.map((i) => ({ itemId: i.id, correct: ids.includes(i.id) }));

test("itemDifficulty: p=0.5 → 0; qiyin savol musbat, oson manfiy; 0/1 chetda cheksiz emas", () => {
  assert.ok(Math.abs(itemDifficulty(50, 100)) < 1e-9);
  assert.ok(itemDifficulty(10, 100) > 0);
  assert.ok(itemDifficulty(90, 100) < 0);
  assert.ok(Number.isFinite(itemDifficulty(0, 100)));
  assert.ok(Number.isFinite(itemDifficulty(100, 100)));
  assert.ok(Number.isFinite(itemDifficulty(5, 0)));
});

test("calibrateItems: kam ma'lumotli savol kalibrlanmaydi; o'rtacha 0 ga markazlanadi", () => {
  const out = calibrateItems({
    a: { correct: 5, total: 10 },
    b: { correct: 80, total: 100 },
    c: { correct: 20, total: 100 },
  });
  assert.deepEqual(out.map((o) => o.id).sort(), ["b", "c"]);
  const mean = out.reduce((s, o) => s + o.difficulty, 0) / out.length;
  assert.ok(Math.abs(mean) < 1e-9);
  assert.deepEqual(calibrateItems({}), []);
});

test("estimateAbility: ball oshsa theta oshadi (monotonlik)", () => {
  const sets = [["e1"], ["e1", "e2"], ["e1", "e2", "m1"], ["e1", "e2", "m1", "h1"]];
  const thetas = sets.map((s) => estimateAbility(items, resp(s)).theta);
  for (let i = 1; i < thetas.length; i++) assert.ok(thetas[i] > thetas[i - 1], `${thetas}`);
});

test("estimateAbility: to'liq va nol ball — cheklangan, NaN emas", () => {
  const hi = estimateAbility(items, resp(items.map((i) => i.id)));
  const lo = estimateAbility(items, resp([]));
  assert.equal(hi.status, "extreme_high");
  assert.equal(lo.status, "extreme_low");
  for (const e of [hi, lo]) {
    assert.ok(Number.isFinite(e.theta) && Math.abs(e.theta) <= 6);
  }
  assert.ok(hi.theta > 0 && lo.theta < 0);
});

test("estimateAbility: ma'lumot yo'q → no_data (o'ylab topilgan natija yo'q)", () => {
  const e = estimateAbility(items, []);
  assert.equal(e.status, "no_data");
});

test("weightedScore: chegaralar — hammasi to'g'ri=75, hech biri=0", () => {
  assert.equal(weightedScore(items, resp(items.map((i) => i.id))), 75);
  assert.equal(weightedScore(items, resp([])), 0);
  assert.equal(weightedScore(items, []), 0);
});

test("weightedScore: bir xil raw ball, qiyin savolni yechgan ko'proq oladi", () => {
  const hard = weightedScore(items, resp(["h2", "h1"]));
  const easy = weightedScore(items, resp(["e1", "e2"]));
  assert.ok(hard > easy, `${hard} > ${easy}`);
});

test("weightedScore: to'g'ri javob qo'shilsa ball hech qachon kamaymaydi", () => {
  const order = ["e1", "e2", "m1", "h1", "h2"];
  let prev = -1;
  for (let k = 0; k <= order.length; k++) {
    const s = weightedScore(items, resp(order.slice(0, k)));
    assert.ok(s >= prev);
    prev = s;
  }
});

test("SUIISTE'MOL: bir savolga takroriy javob — faqat birinchisi hisobga olinadi", () => {
  const spam = [
    { itemId: "h2", correct: false },
    ...Array.from({ length: 20 }, () => ({ itemId: "h2", correct: true })),
  ];
  const once = weightedScore(items, [{ itemId: "h2", correct: false }]);
  assert.equal(weightedScore(items, spam), once);
});

test("SUIISTE'MOL: noma'lum savol ID'lari ball bermaydi", () => {
  const fake = Array.from({ length: 50 }, (_, i) => ({ itemId: "x" + i, correct: true }));
  assert.equal(weightedScore(items, fake), 0);
  assert.equal(estimateAbility(items, fake).status, "no_data");
});

test("SUIISTE'MOL: NaN/Infinity qiyinlik natijani buzmaydi", () => {
  const bad = [
    { id: "a", difficulty: NaN },
    { id: "b", difficulty: Infinity },
    { id: "c", difficulty: 0 },
  ];
  const r = scoreAttempt(
    bad,
    bad.map((i) => ({ itemId: i.id, correct: true })),
  );
  assert.ok(Number.isFinite(r.score) && r.score <= 75);
  assert.ok(Number.isFinite(r.theta));
});

test("gradeFor: chegara qiymatlari va darajasizlik", () => {
  assert.equal(gradeFor(75), "A+");
  assert.equal(gradeFor(70), "A+");
  assert.equal(gradeFor(69.9), "A");
  assert.equal(gradeFor(46), "C");
  assert.equal(gradeFor(45.9), "—");
  assert.equal(gradeFor(0), "—");
  assert.equal(gradeFor(60, [{ grade: "X", min: 10 }]), "X");
});

test("FR2 INVARIANT: tushuntirish har doim to'liq (hatto no_data/extreme holatda ham)", () => {
  const cases = [
    scoreAttempt(items, resp(items.map((i) => i.id))),
    scoreAttempt(items, resp([])),
    scoreAttempt(items, []),
    scoreAttempt([], []),
    scoreAttempt(items, resp(["m1"])),
  ];
  for (const r of cases) {
    assert.ok(r.explanation.summary.length > 10);
    assert.ok(r.explanation.steps.length >= 3);
    assert.ok(r.explanation.steps.every((s) => typeof s === "string" && s.length > 0));
    assert.ok(
      !/NaN|undefined|Infinity/.test(r.explanation.summary + r.explanation.steps.join(" ")),
    );
  }
});

test("scoreAttempt: keyingi daraja uchun yetishmayotgan ball to'g'ri", () => {
  const r = scoreAttempt(items, resp(["e1", "e2", "m1"]));
  const next = [...DEFAULT_BANDS].sort((a, b) => a.min - b.min).find((b) => b.min > r.score);
  assert.equal(r.explanation.nextGrade, next.grade);
  assert.ok(Math.abs(r.explanation.pointsToNextGrade - (next.min - r.score)) < 0.11);
  const top = scoreAttempt(items, resp(items.map((i) => i.id)));
  assert.equal(top.explanation.nextGrade, null);
  assert.equal(top.explanation.pointsToNextGrade, null);
});

test("scoreAttempt: hardSolved/easyMissed to'g'ri tanlanadi", () => {
  const r = scoreAttempt(items, resp(["h1", "h2", "m1"]));
  assert.deepEqual(r.explanation.hardSolved, ["h2", "h1", "m1"]);
  assert.deepEqual(r.explanation.easyMissed, ["e1", "e2"]);
});
