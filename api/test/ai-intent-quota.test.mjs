/** [workstream E] per-intent daily limits (pure decideQuota): solve 3 / explain 5 / create 1, admins unlimited, budget still wins. */
import { test } from "vitest";
import assert from "node:assert";
import {
  decideQuota,
  dailyLimitFor,
  isAdminUser,
  quotaDenyReply,
  KIND_OF_INTENT,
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

test("default limits: solve 3, explain 5, create 1", () => {
  assert.equal(dailyLimitFor({ dailyFreeLimit: 3 }), 3);
  assert.equal(dailyLimitFor({ dailyFreeLimit: 3, intent: "solve" }), 3);
  assert.equal(dailyLimitFor({ dailyFreeLimit: 3, intent: "explain" }), 5);
  assert.equal(dailyLimitFor({ dailyFreeLimit: 3, intent: "create" }), 1);
});

test("explain: 5 allowed, 6th denied (daily_limit); solve limit untouched", () => {
  assert.deepEqual(decideQuota({ ...base, intent: "explain", usedToday: 4 }), {
    allow: true,
    free: true,
    remainingFree: 0,
  });
  assert.deepEqual(decideQuota({ ...base, intent: "explain", usedToday: 5 }), {
    allow: false,
    reason: "daily_limit",
  });
  // 4 explanations used does not matter to a solve request (counts are per intent: usedToday is already per intent)
  assert.equal(decideQuota({ ...base, intent: "solve", usedToday: 0 }).allow, true);
});

test("create: exactly 1 per day", () => {
  assert.deepEqual(decideQuota({ ...base, intent: "create", usedToday: 0 }), {
    allow: true,
    free: true,
    remainingFree: 0,
  });
  assert.deepEqual(decideQuota({ ...base, intent: "create", usedToday: 1 }), {
    allow: false,
    reason: "daily_limit",
  });
});

test("solve limit follows ai_config.daily_free_limit; explain/create ignore it", () => {
  assert.equal(
    decideQuota({ ...base, dailyFreeLimit: 10, intent: "solve", usedToday: 9 }).allow,
    true,
  );
  assert.equal(
    decideQuota({ ...base, dailyFreeLimit: 10, intent: "create", usedToday: 1 }).allow,
    false,
  );
  assert.equal(
    decideQuota({ ...base, dailyFreeLimit: 0, intent: "explain", usedToday: 0 }).allow,
    true,
  );
});

test("NEGATIVE: garbage limits fail closed (NaN, negative, Infinity)", () => {
  assert.equal(decideQuota({ ...base, dailyFreeLimit: NaN }).allow, false);
  assert.equal(decideQuota({ ...base, dailyFreeLimit: -5 }).allow, false);
  assert.equal(decideQuota({ ...base, dailyFreeLimit: Infinity }).allow, false);
  assert.equal(
    decideQuota({ ...base, intent: "explain", intentLimits: { explain: NaN } }).allow,
    false,
  );
});

test("admins: unlimited daily, but disabled and the monthly budget still stop them", () => {
  assert.equal(
    decideQuota({ ...base, intent: "create", usedToday: 50, unlimited: true }).allow,
    true,
  );
  assert.deepEqual(
    decideQuota({ ...base, intent: "create", usedToday: 50, unlimited: true, spentMonthUsd: 60 }),
    { allow: false, reason: "budget" },
  );
  assert.deepEqual(decideQuota({ ...base, unlimited: true, enabled: false }), {
    allow: false,
    reason: "disabled",
  });
});

test("budget ($50/month) is global across intents and wins over the daily limit", () => {
  assert.deepEqual(decideQuota({ ...base, intent: "explain", spentMonthUsd: 49.9 }), {
    allow: false,
    reason: "budget",
  });
  assert.deepEqual(decideQuota({ ...base, intent: "create", spentMonthUsd: 50, usedToday: 1 }), {
    allow: false,
    reason: "budget",
  });
});

test("isAdminUser: DB role or ROOT_TELEGRAM_IDS only", () => {
  assert.equal(isAdminUser({ role: "admin" }, ""), true);
  assert.equal(isAdminUser({ role: "superadmin" }, ""), true);
  assert.equal(isAdminUser({ role: "user", telegramId: "5" }, "5, 6"), true);
  assert.equal(isAdminUser({ role: "user", telegramId: "7" }, "5, 6"), false);
  assert.equal(isAdminUser({ role: "user", telegramId: "" }, ""), false);
  assert.equal(isAdminUser({ role: "ADMIN" }, ""), false, "role match is exact");
});

test("limit messages: Uzbek (3 scripts) and distinct per intent; budget/disabled texts", () => {
  assert.match(quotaDenyReply("daily_limit", "solve"), /limit tugadi.*3 ta yechim/);
  assert.match(quotaDenyReply("daily_limit", "explain"), /5 ta tushuntirish/);
  assert.match(quotaDenyReply("daily_limit", "create"), /1 ta hujjat.*20 bet/);
  assert.match(quotaDenyReply("daily_limit", "create", "uz_cyrl"), /ҳужжат/);
  assert.match(quotaDenyReply("daily_limit", "explain", "ru"), /объяснений/);
  assert.match(quotaDenyReply("budget", "solve"), /vaqtincha to'xtatilgan/);
  assert.match(quotaDenyReply("disabled", "create"), /yoqilmagan/);
  assert.equal(
    new Set(["solve", "explain", "create"].map((i) => quotaDenyReply("daily_limit", i))).size,
    3,
  );
});

test("job kinds per intent", () => {
  assert.deepEqual(KIND_OF_INTENT, { solve: "image_solve", explain: "explain", create: "create" });
});
