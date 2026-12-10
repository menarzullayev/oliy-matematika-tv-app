/** [workstream P] decideQuota: Pro plan, weekly cap, bonus attempts (pure, no DB). */
import { test } from "vitest";
import assert from "node:assert";
import {
  decideQuota,
  PRO_INTENT_LIMITS,
  PRO_WEEKLY_SOLVE_CAP,
  quotaDenyReply,
  tashkentWeekStart,
} from "../dist/ai/domain/quota.js";

const base = {
  enabled: true,
  dailyFreeLimit: 3,
  usedToday: 0,
  monthlyBudgetUsd: 50,
  spentMonthUsd: 0,
  inFlight: 0,
  estCostUsd: 0.25,
};

test("Pro kunlik limitlar: solve 10 / explain 15 / create 2; free o'zgarmaydi", () => {
  assert.deepEqual(PRO_INTENT_LIMITS, { solve: 10, explain: 15, create: 2 });
  assert.equal(decideQuota({ ...base, plan: "pro", usedToday: 9 }).allow, true);
  assert.deepEqual(decideQuota({ ...base, plan: "pro", usedToday: 10 }), {
    allow: false,
    reason: "daily_limit",
  });
  assert.equal(decideQuota({ ...base, plan: "pro", intent: "explain", usedToday: 14 }).allow, true);
  assert.equal(
    decideQuota({ ...base, plan: "pro", intent: "explain", usedToday: 15 }).allow,
    false,
  );
  assert.equal(decideQuota({ ...base, plan: "pro", intent: "create", usedToday: 1 }).allow, true);
  assert.equal(decideQuota({ ...base, plan: "pro", intent: "create", usedToday: 2 }).allow, false);
  assert.equal(
    decideQuota({ ...base, plan: "free", usedToday: 3 }).allow,
    false,
    "free 3 da to'xtaydi",
  );
  // Pro is never worse than free: an admin-raised free limit of 20 applies to Pro too
  assert.equal(
    decideQuota({ ...base, dailyFreeLimit: 20, plan: "pro", usedToday: 15 }).allow,
    true,
  );
});

test("Pro haftalik tepa: 50 masala; tepaga yetsa weekly_limit (kunlik qolgan bo'lsa ham); faqat solve uchun", () => {
  assert.equal(PRO_WEEKLY_SOLVE_CAP, 50);
  assert.equal(decideQuota({ ...base, plan: "pro", usedThisWeek: 49 }).allow, true);
  assert.deepEqual(decideQuota({ ...base, plan: "pro", usedThisWeek: 50, usedToday: 0 }), {
    allow: false,
    reason: "weekly_limit",
  });
  assert.deepEqual(
    decideQuota({ ...base, plan: "pro", usedThisWeek: 50, usedToday: 10 }),
    { allow: false, reason: "weekly_limit" },
    "haftalik sabab birinchi",
  );
  assert.equal(
    decideQuota({ ...base, plan: "pro", usedThisWeek: 500, intent: "explain" }).allow,
    true,
    "tushuntirishga haftalik tepa yo'q",
  );
  assert.deepEqual(
    decideQuota({ ...base, plan: "pro", usedThisWeek: NaN }),
    { allow: false, reason: "weekly_limit" },
    "axlat => fail-closed",
  );
  assert.deepEqual(
    decideQuota({ ...base, plan: "pro", usedThisWeek: 48 }),
    { allow: true, free: true, remainingFree: 1 },
    "qoldiq haftalik bilan cheklanadi",
  );
  assert.equal(
    decideQuota({ ...base, plan: "free", usedThisWeek: 999 }).allow,
    true,
    "free'ga haftalik tepa tegmaydi",
  );
  assert.equal(
    decideQuota({ ...base, plan: "pro", usedThisWeek: 99, unlimited: true }).allow,
    true,
    "admin cheksiz",
  );
});

test("Toshkent haftasi: dushanba 00:00 (UTC+5); yakshanba kechasi hali o'tgan hafta", () => {
  assert.equal(
    tashkentWeekStart(new Date("2026-11-15T12:00:00Z")).toISOString(),
    "2026-11-08T19:00:00.000Z",
  ); // yakshanba
  assert.equal(
    tashkentWeekStart(new Date("2026-11-15T18:59:00Z")).toISOString(),
    "2026-11-08T19:00:00.000Z",
  ); // yakshanba 23:59 Toshkent
  assert.equal(
    tashkentWeekStart(new Date("2026-11-15T19:00:00Z")).toISOString(),
    "2026-11-15T19:00:00.000Z",
  ); // dushanba 00:00 Toshkent
  assert.equal(
    tashkentWeekStart(new Date("2026-11-11T05:00:00Z")).toISOString(),
    "2026-11-08T19:00:00.000Z",
  ); // chorshanba
});

test("bonus urinish: faqat free va faqat kunlik limit tugagach; Pro/admin'da ishlatilmaydi; byudjet ustun", () => {
  assert.deepEqual(decideQuota({ ...base, usedToday: 3, bonusAttempts: 2 }), {
    allow: true,
    free: false,
    remainingFree: 0,
    bonus: true,
  });
  assert.deepEqual(
    decideQuota({ ...base, usedToday: 2, bonusAttempts: 2 }),
    { allow: true, free: true, remainingFree: 0 },
    "kunlik limit qolgan: bonus tegilmaydi",
  );
  assert.deepEqual(decideQuota({ ...base, usedToday: 3, bonusAttempts: 0 }), {
    allow: false,
    reason: "daily_limit",
  });
  assert.deepEqual(decideQuota({ ...base, usedToday: 3, bonusAttempts: -5 }), {
    allow: false,
    reason: "daily_limit",
  });
  assert.deepEqual(decideQuota({ ...base, plan: "pro", usedToday: 10, bonusAttempts: 5 }), {
    allow: false,
    reason: "daily_limit",
  });
  assert.deepEqual(decideQuota({ ...base, usedToday: 3, bonusAttempts: 2, spentMonthUsd: 60 }), {
    allow: false,
    reason: "budget",
  });
});

test("rad matnlari: Pro matni free matnidan farq qiladi; haftalik xabar aniq; uchala til", () => {
  assert.match(
    quotaDenyReply("daily_limit", "solve", "uz_latn", "pro"),
    /Pro limiti tugadi.*10 ta yechim/,
  );
  assert.match(quotaDenyReply("daily_limit", "solve", "uz_latn"), /kuniga 3 ta yechim/);
  for (const lang of ["uz_latn", "uz_cyrl", "ru"])
    assert.match(quotaDenyReply("weekly_limit", "solve", lang, "pro"), /50/);
  assert.match(quotaDenyReply("weekly_limit", "solve", "uz_latn", "pro"), /dushanba/);
});
