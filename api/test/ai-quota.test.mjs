import { test } from "vitest";
import assert from "node:assert";
import {
  decideQuota,
  tashkentDayStart,
  tashkentMonthStart,
  tashkentMonthKey,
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

test("fail-closed: o'chiq bo'lsa hech kimga ruxsat yo'q", () => {
  assert.deepEqual(decideQuota({ ...base, enabled: false }), { allow: false, reason: "disabled" });
});

test("kunlik bepul limit: 3 ta ruxsat, 4-chisi rad", () => {
  assert.deepEqual(decideQuota({ ...base, usedToday: 0 }), {
    allow: true,
    free: true,
    remainingFree: 2,
  });
  assert.deepEqual(decideQuota({ ...base, usedToday: 2 }), {
    allow: true,
    free: true,
    remainingFree: 0,
  });
  assert.deepEqual(decideQuota({ ...base, usedToday: 3 }), { allow: false, reason: "daily_limit" });
  assert.deepEqual(decideQuota({ ...base, usedToday: 99 }), {
    allow: false,
    reason: "daily_limit",
  });
});

test("to'langan kredit bor bo'lsa bepul limitdan keyin ham ruxsat (free=false)", () => {
  assert.deepEqual(decideQuota({ ...base, usedToday: 3, hasPaidCredit: true }), {
    allow: true,
    free: false,
    remainingFree: 0,
  });
});

test("byudjet: sarf + kutilayotganlar zaxirasi + bu ish chegaradan oshsa rad (kunlik limitdan USTUN)", () => {
  assert.equal(
    decideQuota({ ...base, spentMonthUsd: 49.74 }).allow,
    true,
    "49.74+0.25 = 49.99 <= 50",
  );
  assert.deepEqual(decideQuota({ ...base, spentMonthUsd: 49.76 }), {
    allow: false,
    reason: "budget",
  });
  // 100 ta ish navbatda (zaxira 25$) + 24.8$ sarf => 49.8 + 0.25 > 50
  assert.deepEqual(decideQuota({ ...base, spentMonthUsd: 24.8, inFlight: 100 }), {
    allow: false,
    reason: "budget",
  });
  // byudjet va limit birga bo'lsa budget sababi ko'rsatiladi
  assert.deepEqual(decideQuota({ ...base, spentMonthUsd: 60, usedToday: 3 }), {
    allow: false,
    reason: "budget",
  });
});

test("manfiy/NaN-ga o'xshash kirishlar xavfsiz (inFlight<0 zaxirani kamaytirmaydi)", () => {
  assert.equal(decideQuota({ ...base, spentMonthUsd: 49.9, inFlight: -50 }).allow, false);
});

test("Toshkent kuni/oyi (UTC+5): chegara aniq", () => {
  // 2026-11-14 19:30 UTC = Toshkentda 15-noyabr 00:30 => kun 15-ning 00:00 (= 14-ning 19:00 UTC)
  assert.equal(
    tashkentDayStart(new Date("2026-11-14T19:30:00Z")).toISOString(),
    "2026-11-14T19:00:00.000Z",
  );
  // 2026-11-14 18:59 UTC = Toshkentda hali 14-noyabr 23:59
  assert.equal(
    tashkentDayStart(new Date("2026-11-14T18:59:00Z")).toISOString(),
    "2026-11-13T19:00:00.000Z",
  );
  // oy: 2026-11-30 20:00 UTC = 1-dekabr 01:00 Toshkent
  assert.equal(tashkentMonthKey(new Date("2026-11-30T20:00:00Z")), "2026-12");
  assert.equal(
    tashkentMonthStart(new Date("2026-11-30T20:00:00Z")).toISOString(),
    "2026-11-30T19:00:00.000Z",
  );
  assert.equal(tashkentMonthKey(new Date("2026-11-30T18:00:00Z")), "2026-11");
});
