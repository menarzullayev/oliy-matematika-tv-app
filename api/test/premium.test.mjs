import { test } from "vitest";
import assert from "node:assert";
import { isValidCodeFormat, generateCode, verifyUrl } from "../dist/certificates/domain/code.js";
import {
  computeExpiry,
  isSubscriptionActive,
  TIER_DAYS,
} from "../dist/payment/domain/subscription.js";
import { extendByDays } from "../dist/shared/domain/subscription.js";
import { canAccessTier, tierCatalog } from "../dist/payment/domain/tiers.js";
import { TIER_RANK } from "../dist/shared/domain/tiers.js";
import { rankUsers, referralReward, profileStats } from "../dist/user/domain/ranking.js";

const DAY = 24 * 60 * 60 * 1000;

// ─────────────── Sertifikat kodi ───────────────
test("generateCode: MP- + 8 belgi format", () => {
  const code = generateCode();
  assert.ok(isValidCodeFormat(code), `format noto'g'ri: ${code}`);
  assert.equal(code.length, 11); // "MP-" + 8
  assert.ok(code.startsWith("MP-"));
});

test("generateCode: chalkash belgilar (0,O,1,I) yo'q", () => {
  // Deterministik rng: har doim 0-indeks → birinchi alfavit belgisi
  const code = generateCode(() => 0);
  assert.ok(!/[01OI]/.test(code.slice(3)), `chalkash belgi bor: ${code}`);
  assert.ok(isValidCodeFormat(code));
});

test("isValidCodeFormat: yaroqsizlar rad etiladi", () => {
  assert.equal(isValidCodeFormat("mp-ABCDEFGH"), false); // kichik prefiks
  assert.equal(isValidCodeFormat("MP-ABC"), false); // qisqa
  assert.equal(isValidCodeFormat("MP-ABCDEFG1"), false); // 1 taqiqlangan
  assert.equal(isValidCodeFormat("XX-ABCDEFGH"), false); // prefiks noto'g'ri
  assert.equal(isValidCodeFormat(""), false);
});

test("generateCode: takrorlanmaslik (100 ta unikal ehtimol)", () => {
  const set = new Set();
  for (let i = 0; i < 100; i++) set.add(generateCode());
  assert.ok(set.size >= 99, `juda ko'p takror: ${set.size}`);
});

test("verifyUrl: base slash tozalanadi + yo'l", () => {
  assert.equal(
    verifyUrl("MP-ABCDEFGH", "https://x.uz/"),
    "https://x.uz/certificates/MP-ABCDEFGH/verify",
  );
  assert.equal(
    verifyUrl("MP-ABCDEFGH", "https://x.uz"),
    "https://x.uz/certificates/MP-ABCDEFGH/verify",
  );
});

// ─────────────── Obuna muddati ───────────────
test("computeExpiry: yangi obuna now + 30 kun", () => {
  const now = 1_000_000_000_000;
  const exp = computeExpiry("standart", now, null);
  assert.equal(exp, now + TIER_DAYS.standart * DAY);
});

test("computeExpiry: faol obunani UZAYTIRADI (currentExpiry'дан)", () => {
  const now = 1_000_000_000_000;
  const current = now + 10 * DAY; // hali 10 kun bor
  const exp = computeExpiry("pro", now, current);
  assert.equal(exp, current + TIER_DAYS.pro * DAY);
});

test("computeExpiry: eskirgan obuna now'дан boshlanadi", () => {
  const now = 1_000_000_000_000;
  const expired = now - 5 * DAY;
  const exp = computeExpiry("standart", now, expired);
  assert.equal(exp, now + TIER_DAYS.standart * DAY);
});

test("isSubscriptionActive: kelajak faol, o'tgan/null emas", () => {
  const now = 1_000_000_000_000;
  assert.equal(isSubscriptionActive(now + DAY, now), true);
  assert.equal(isSubscriptionActive(now - DAY, now), false);
  assert.equal(isSubscriptionActive(null, now), false);
});

test("extendByDays: faolni uzaytiradi, eskirgan now'дан", () => {
  const now = 1_000_000_000_000;
  assert.equal(extendByDays(now + 2 * DAY, 3, now), now + 5 * DAY);
  assert.equal(extendByDays(now - DAY, 3, now), now + 3 * DAY);
  assert.equal(extendByDays(null, 3, now), now + 3 * DAY);
});

// ─────────────── Tier gate ───────────────
test("canAccessTier: yuqori/teng tier kiradi, past kirmaydi", () => {
  assert.equal(canAccessTier("free", "free"), true);
  assert.equal(canAccessTier("standart", "standart"), true);
  assert.equal(canAccessTier("standart", "pro"), true); // pro >= standart
  assert.equal(canAccessTier("pro", "standart"), false);
  assert.equal(canAccessTier("standart", "free"), false);
});

test("canAccessTier: admin/superadmin hammaga kiradi", () => {
  assert.equal(canAccessTier("pro", "free", "admin"), true);
  assert.equal(canAccessTier("pro", "free", "superadmin"), true);
  assert.equal(canAccessTier("pro", "free", "user"), false);
});

test("TIER_RANK: free<standart<pro", () => {
  assert.ok(TIER_RANK.free < TIER_RANK.standart);
  assert.ok(TIER_RANK.standart < TIER_RANK.pro);
});

test("tierCatalog: 3 tarif + narxlar", () => {
  const cat = tierCatalog({ standart: 30000, pro: 50000 });
  assert.equal(cat.length, 3);
  assert.equal(cat.find((c) => c.tier === "free").price, 0);
  assert.equal(cat.find((c) => c.tier === "standart").price, 30000);
  assert.equal(cat.find((c) => c.tier === "pro").price, 50000);
});

// ─────────────── Leaderboard ranking ───────────────
test("rankUsers: ball bo'yicha kamayish + rank", () => {
  const ranked = rankUsers([
    { userId: "a", totalScore: 10 },
    { userId: "b", totalScore: 30 },
    { userId: "c", totalScore: 20 },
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

test("rankUsers: teng ballда userId barqaror tartib", () => {
  const ranked = rankUsers([
    { userId: "z", totalScore: 5 },
    { userId: "a", totalScore: 5 },
  ]);
  assert.equal(ranked[0].userId, "a"); // a < z
  assert.equal(ranked[0].rank, 1);
  assert.equal(ranked[1].rank, 2);
});

test("rankUsers: bo'sh massiv", () => {
  assert.deepEqual(rankUsers([]), []);
});

// ─────────────── Referral reward ───────────────
test("referralReward: 0 → 0", () => {
  assert.equal(referralReward(0), 0);
});

test("referralReward: 3 do'st → 9 kun (3*3)", () => {
  assert.equal(referralReward(3, 3, 5, 5), 9);
});

test("referralReward: 5 do'st → 25+5 bonus = 30 (har 5-chida +5)", () => {
  assert.equal(referralReward(5, 5, 5, 5), 30); // 5*5 + floor(5/5)*5
});

test("referralReward: bonusEvery=0 bonusni o'chiradi", () => {
  assert.equal(referralReward(10, 3, 0, 5), 30);
});

// ─────────────── Profil statistikasi ───────────────
test("profileStats: yakunlanganlar bo'yicha avg/best", () => {
  const s = profileStats([
    { percentage: 80, status: "completed" },
    { percentage: 60, status: "completed" },
    { percentage: 100, status: "in_progress" }, // hisoblanmaydi
  ]);
  assert.equal(s.completed, 2);
  assert.equal(s.avgPercent, 70); // (80+60)/2
  assert.equal(s.bestPercent, 80);
});

test("profileStats: yakunlangan yo'q → 0", () => {
  const s = profileStats([{ percentage: 50, status: "in_progress" }]);
  assert.deepEqual(s, { completed: 0, avgPercent: 0, bestPercent: 0 });
});
