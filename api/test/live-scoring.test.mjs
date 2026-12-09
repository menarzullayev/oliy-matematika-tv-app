import { test } from "vitest";
import assert from "node:assert";
import {
  pointsForAnswer,
  addScore,
  rankLeaderboard,
  duelWinner,
  botScore,
} from "../dist/live/domain/scoring.js";

// ─────────────── pointsForAnswer ───────────────
test("pointsForAnswer: to'g'ri → basePoints", () => {
  assert.equal(pointsForAnswer(true, 100), 100);
});

test("pointsForAnswer: xato → 0", () => {
  assert.equal(pointsForAnswer(false, 100), 0);
});

test("pointsForAnswer: manfiy basePoints → 0 (clamp)", () => {
  assert.equal(pointsForAnswer(true, -50), 0);
});

// ─────────────── addScore ───────────────
test("addScore: to'g'ri javob ball qo'shadi", () => {
  assert.equal(addScore(200, true, 100), 300);
});

test("addScore: xato javob balni o'zgartirmaydi", () => {
  assert.equal(addScore(200, false, 100), 200);
});

test("addScore: ball hech qachon manfiy bo'lmaydi (clamp 0)", () => {
  // -500 + 100 = -400 → 0 ga clamp
  assert.equal(addScore(-500, true, 100), 0);
  // -50 + 100 = 50 (musbat qoladi)
  assert.equal(addScore(-50, true, 100), 50);
});

// ─────────────── rankLeaderboard ───────────────
test("rankLeaderboard: ball bo'yicha kamayish tartibi + rank", () => {
  const ranked = rankLeaderboard([
    { userId: "a", score: 100 },
    { userId: "b", score: 300 },
    { userId: "c", score: 200 },
  ]);
  assert.deepEqual(
    ranked.map((r) => [r.userId, r.rank]),
    [
      ["b", 1],
      ["c", 2],
      ["a", 3],
    ],
  );
});

test("rankLeaderboard: teng ballda tugatgan oldinda", () => {
  const ranked = rankLeaderboard([
    { userId: "a", score: 100, isCompleted: false },
    { userId: "b", score: 100, isCompleted: true },
  ]);
  assert.equal(ranked[0].userId, "b");
  assert.equal(ranked[0].rank, 1);
});

test("rankLeaderboard: kirish massivini o'zgartirmaydi (immutable)", () => {
  const input = [
    { userId: "a", score: 100 },
    { userId: "b", score: 300 },
  ];
  rankLeaderboard(input);
  assert.equal(input[0].userId, "a"); // asl tartib saqlanadi
});

test("rankLeaderboard: bo'sh massiv → bo'sh", () => {
  assert.deepEqual(rankLeaderboard([]), []);
});

// ─────────────── duelWinner ───────────────
test("duelWinner: user1 yutadi", () => {
  assert.equal(duelWinner(300, 200), "user1");
});

test("duelWinner: user2 yutadi", () => {
  assert.equal(duelWinner(100, 400), "user2");
});

test("duelWinner: durrang", () => {
  assert.equal(duelWinner(200, 200), "draw");
});

// ─────────────── botScore ───────────────
test("botScore: rng=0 → barchasi to'g'ri (accuracy=0.6)", () => {
  // rng() < 0.6 doim rost (0 < 0.6) → har savol to'g'ri
  assert.equal(
    botScore(5, 100, 0.6, () => 0),
    500,
  );
});

test("botScore: rng=0.9 → hech biri to'g'ri emas (accuracy=0.6)", () => {
  // 0.9 < 0.6 doim yolg'on → 0 ball
  assert.equal(
    botScore(5, 100, 0.6, () => 0.9),
    0,
  );
});

test("botScore: 0 savol → 0 ball", () => {
  assert.equal(
    botScore(0, 100, 0.6, () => 0),
    0,
  );
});

// ───── REQ-004 / EVID-038: multi_select ─────
import { scoreSelection } from "../dist/live/domain/scoring.js";
const OPTS = [
  { id: "a", isCorrect: true },
  { id: "b", isCorrect: false },
  { id: "c", isCorrect: true },
  { id: "d", isCorrect: false },
];
test("multi_select: aynan to'g'ri to'plam — to'g'ri (tartibdan qat'i nazar)", () => {
  assert.deepEqual(scoreSelection("multi_select", ["c", "a"], OPTS), {
    valid: true,
    isCorrect: true,
    ids: ["a", "c"],
  });
});
test("multi_select: qisman / ortiqcha tanlov — QISMAN BALL YO'Q", () => {
  assert.equal(scoreSelection("multi_select", ["a"], OPTS).isCorrect, false, "yetishmaydi");
  assert.equal(scoreSelection("multi_select", ["a", "c", "b"], OPTS).isCorrect, false, "ortiqcha");
  assert.equal(scoreSelection("multi_select", ["b", "d"], OPTS).isCorrect, false);
});
test("multi_select: dublikat (double-tap) bitta deb hisoblanadi", () => {
  assert.equal(scoreSelection("multi_select", ["a", "a", "c", "c"], OPTS).isCorrect, true);
});
test("selection: yaroqsiz kirishlar rad etiladi (jim ball emas)", () => {
  for (const bad of [[], [""], [1], [null], ["zzz"], ["a", "zzz"], {}, undefined, null]) {
    assert.equal(scoreSelection("multi_select", bad, OPTS).valid, false, JSON.stringify(bad));
  }
  assert.equal(scoreSelection("multi_select", Array(50).fill("a"), OPTS).valid, false, "juda ko'p");
});
test("single_choice: aynan bitta variant; ikki variant yuborib 'to'g'ri'ni yashirib bo'lmaydi", () => {
  assert.equal(scoreSelection("single_choice", "a", OPTS).isCorrect, true);
  assert.equal(scoreSelection("single_choice", ["a"], OPTS).isCorrect, true);
  assert.equal(scoreSelection("single_choice", ["a", "b"], OPTS).valid, false);
  assert.equal(scoreSelection("single_choice", ["a", "c"], OPTS).valid, false);
});
test("multi_select: to'g'ri variant belgilanmagan savol hech qachon 'to'g'ri' bo'lmaydi", () => {
  const none = [
    { id: "a", isCorrect: false },
    { id: "b", isCorrect: false },
  ];
  assert.equal(scoreSelection("multi_select", ["a"], none).isCorrect, false);
});
