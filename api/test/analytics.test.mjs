import { test } from "vitest";
import assert from "node:assert";
import { buildAnalytics } from "../dist/admin/domain/analytics.js";

function sample(overrides = {}) {
  return {
    totalUsers: 10,
    premiumUsers: 3,
    attempts: [{ status: "completed" }, { status: "completed" }, { status: "in_progress" }],
    simulatorAttempts: [{ status: "completed" }],
    lessonAttempts: [{ status: "completed" }, { status: "in_progress" }],
    paymentRequests: [
      { status: "approved", amount: 30000 },
      { status: "approved", amount: 50000 },
      { status: "pending", amount: 30000 },
      { status: "rejected", amount: 50000 },
    ],
    certificates: 4,
    liveParticipations: 7,
    duels: 2,
    ...overrides,
  };
}

// ─────────────── Foydalanuvchi / conversion ───────────────
test("buildAnalytics: users total/premium/free + conversion %", () => {
  const r = buildAnalytics(sample());
  assert.equal(r.users.total, 10);
  assert.equal(r.users.premium, 3);
  assert.equal(r.users.free, 7);
  assert.equal(r.users.conversionPercent, 30); // 3/10
});

test("buildAnalytics: 0 user → conversion 0 (bo'linmani himoya)", () => {
  const r = buildAnalytics(sample({ totalUsers: 0, premiumUsers: 0 }));
  assert.equal(r.users.conversionPercent, 0);
  assert.equal(r.users.free, 0);
});

test("buildAnalytics: premium > total bo'lsa free manfiy emas", () => {
  const r = buildAnalytics(sample({ totalUsers: 2, premiumUsers: 5 }));
  assert.equal(r.users.free, 0);
});

// ─────────────── Urinishlar / completion ───────────────
test("buildAnalytics: attempts total = test+sim+dars, completed to'g'ri", () => {
  const r = buildAnalytics(sample());
  // tests: 3, sim: 1, lessons: 2 → total 6
  assert.equal(r.attempts.total, 6);
  // completed: 2 + 1 + 1 = 4
  assert.equal(r.attempts.completed, 4);
  assert.equal(r.attempts.completionPercent, 67); // 4/6 = 66.6 → 67
});

test("buildAnalytics: urinish yo'q → completion 0", () => {
  const r = buildAnalytics(sample({ attempts: [], simulatorAttempts: [], lessonAttempts: [] }));
  assert.equal(r.attempts.total, 0);
  assert.equal(r.attempts.completionPercent, 0);
});

// ─────────────── To'lov / daromad ───────────────
test("buildAnalytics: revenue = FAQAT approved summasi", () => {
  const r = buildAnalytics(sample());
  assert.equal(r.payments.revenue, 80000); // 30000 + 50000 (pending/rejected chiqarilgan)
  assert.equal(r.payments.pending, 1);
  assert.equal(r.payments.approved, 2);
  assert.equal(r.payments.rejected, 1);
});

test("buildAnalytics: to'lov yo'q → revenue 0", () => {
  const r = buildAnalytics(sample({ paymentRequests: [] }));
  assert.equal(r.payments.revenue, 0);
  assert.equal(r.payments.pending, 0);
});

// ─────────────── Modul usage ───────────────
test("buildAnalytics: moduleUsage started/completed + live/duels", () => {
  const r = buildAnalytics(sample());
  assert.deepEqual(r.moduleUsage.tests, { started: 3, completed: 2 });
  assert.deepEqual(r.moduleUsage.simulators, { started: 1, completed: 1 });
  assert.deepEqual(r.moduleUsage.lessons, { started: 2, completed: 1 });
  assert.equal(r.moduleUsage.live, 7);
  assert.equal(r.moduleUsage.duels, 2);
});

test("buildAnalytics: certificates o'tkaziladi", () => {
  const r = buildAnalytics(sample({ certificates: 9 }));
  assert.equal(r.certificates, 9);
});
