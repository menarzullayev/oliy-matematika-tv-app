import { test } from "vitest";
import assert from "node:assert";
import {
  validatePlanInput,
  canTransition,
  isPurchasable,
  quote,
  MAX_AMOUNT,
} from "../dist/pricing/domain/pricing.js";
import { composeEntitlements, extendExpiry } from "../dist/shared/domain/entitlements.js";

const ok = {
  code: "premium-monthly",
  kind: "subscription",
  amount: 89000,
  durationDays: 30,
  tier: "pro",
  status: "draft",
};
const D = (s) => new Date(s);

test("validatePlanInput: to'g'ri tarif xatosiz", () => {
  assert.deepEqual(validatePlanInput(ok), []);
  assert.deepEqual(validatePlanInput({ ...ok, kind: "one_time", durationDays: null }), []);
  assert.deepEqual(
    validatePlanInput({
      ...ok,
      kind: "freemium_gate",
      amount: 0,
      durationDays: null,
      tier: "free",
    }),
    [],
  );
});

test("validatePlanInput: manfiy/kasr/Infinity/NaN/juda katta narx rad etiladi", () => {
  for (const amount of [-1, 1.5, NaN, Infinity, MAX_AMOUNT + 1, "5000", null, undefined]) {
    assert.ok(
      validatePlanInput({ ...ok, amount }).some((e) => e.startsWith("amount")),
      `amount=${String(amount)}`,
    );
  }
});

test("validatePlanInput: freemium_gate narxi 0 bo'lishi shart; subscription muddatsiz bo'lmaydi", () => {
  assert.ok(validatePlanInput({ ...ok, kind: "freemium_gate", amount: 100 }).length > 0);
  assert.ok(validatePlanInput({ ...ok, durationDays: null }).length > 0);
  assert.ok(validatePlanInput({ ...ok, durationDays: 0 }).length > 0);
});

test("validatePlanInput: noto'g'ri code/kind/tier/sana oralig'i/maxPerUser", () => {
  assert.ok(validatePlanInput({ ...ok, code: "Bad Code!" }).length > 0);
  assert.ok(validatePlanInput({ ...ok, kind: "lifetime" }).length > 0);
  assert.ok(validatePlanInput({ ...ok, tier: "gold" }).length > 0);
  assert.ok(
    validatePlanInput({ ...ok, startsAt: D("2026-02-01"), endsAt: D("2026-01-01") }).length > 0,
  );
  assert.ok(validatePlanInput({ ...ok, maxPerUser: 0 }).length > 0);
});

test("canTransition: hayot sikli; retired terminal", () => {
  assert.ok(canTransition("draft", "active"));
  assert.ok(canTransition("active", "paused"));
  assert.ok(canTransition("paused", "active"));
  assert.ok(!canTransition("draft", "paused"));
  assert.ok(!canTransition("retired", "active"));
  assert.ok(!canTransition("retired", "draft"));
  assert.ok(!canTransition("active", "draft"));
  assert.ok(!canTransition("nope", "active"));
});

test("isPurchasable: status, oyna va foydalanuvchi limiti", () => {
  const now = D("2026-06-01");
  assert.deepEqual(isPurchasable({ ...ok, status: "active" }, now, 0), { ok: true });
  assert.equal(isPurchasable({ ...ok, status: "draft" }, now, 0).reason, "not_active");
  assert.equal(isPurchasable({ ...ok, status: "paused" }, now, 0).reason, "not_active");
  assert.equal(isPurchasable({ ...ok, status: "retired" }, now, 0).reason, "not_active");
  assert.equal(
    isPurchasable({ ...ok, status: "active", startsAt: D("2026-07-01") }, now, 0).reason,
    "not_started",
  );
  assert.equal(
    isPurchasable({ ...ok, status: "active", endsAt: D("2026-06-01") }, now, 0).reason,
    "ended",
  );
  assert.equal(
    isPurchasable({ ...ok, status: "active", maxPerUser: 1 }, now, 1).reason,
    "limit_reached",
  );
  assert.equal(isPurchasable({ ...ok, status: "active", maxPerUser: 2 }, now, 1).ok, true);
});

test("quote: promo yo'q — to'liq narx", () => {
  assert.deepEqual(quote({ amount: 100000 }), {
    listPrice: 100000,
    discount: 0,
    finalPrice: 100000,
    appliedPromo: null,
  });
});

test("quote: foiz va summa chegirmalari", () => {
  assert.equal(quote({ amount: 200000 }, [{ code: "P50", percentOff: 50 }]).finalPrice, 100000);
  assert.equal(quote({ amount: 200000 }, [{ code: "M30", amountOff: 30000 }]).finalPrice, 170000);
  assert.equal(
    quote({ amount: 33333 }, [{ code: "P10", percentOff: 10 }]).finalPrice,
    33333 - 3333,
  );
});

test("EKSPLUATATSIYA: promolar STACK bo'lmaydi — faqat eng yaxshisi", () => {
  const q = quote({ amount: 200000 }, [
    { code: "A", percentOff: 30 },
    { code: "B", percentOff: 30 },
    { code: "C", amountOff: 20000 },
  ]);
  assert.equal(q.discount, 60000, "chegirmalar qo'shilib ketdi (stack)");
  assert.equal(q.finalPrice, 140000);
  assert.equal(q.appliedPromo, "A");
});

test("EKSPLUATATSIYA: manfiy narx hosil bo'lmaydi; 100%+ va manfiy promo e'tiborsiz/cheklangan", () => {
  assert.equal(quote({ amount: 1000 }, [{ code: "X", amountOff: 999999 }]).finalPrice, 0);
  assert.equal(quote({ amount: 1000 }, [{ code: "Y", percentOff: 100 }]).finalPrice, 0);
  assert.equal(
    quote({ amount: 1000 }, [{ code: "Z", percentOff: 150 }]).finalPrice,
    1000,
    "150% promo qabul qilindi",
  );
  assert.equal(quote({ amount: 1000 }, [{ code: "N", percentOff: -50 }]).finalPrice, 1000);
  assert.equal(quote({ amount: 1000 }, [{ code: "N", amountOff: -500 }]).finalPrice, 1000);
  assert.equal(
    quote({ amount: 1000 }, [{ code: "F", percentOff: NaN, amountOff: Infinity }]).finalPrice,
    1000 - 0,
    "Infinity amountOff",
  );
  assert.equal(quote({ amount: -5 }).finalPrice, 0);
  assert.equal(quote({ amount: NaN }).finalPrice, 0);
});

test("quote: natija har doim butun va [0, list] oralig'ida", () => {
  for (const amount of [0, 1, 999, 49999, 123457]) {
    for (const pct of [0, 1, 7, 33, 99, 100]) {
      const q = quote({ amount }, [{ code: "p", percentOff: pct }]);
      assert.ok(Number.isInteger(q.finalPrice) && q.finalPrice >= 0 && q.finalPrice <= amount);
      assert.equal(q.finalPrice + q.discount, q.listPrice);
    }
  }
});

test("extendExpiry: faol obuna uzayadi, tugaganidan hozirdan boshlanadi (ikki hisoblanmaydi)", () => {
  const now = D("2026-06-01T00:00:00Z");
  const active = D("2026-06-10T00:00:00Z");
  assert.equal(
    extendExpiry(active, now, 30).toISOString(),
    D("2026-07-10T00:00:00Z").toISOString(),
  );
  assert.equal(
    extendExpiry(D("2026-05-01T00:00:00Z"), now, 30).toISOString(),
    D("2026-07-01T00:00:00Z").toISOString(),
  );
  assert.equal(extendExpiry(null, now, 30).toISOString(), D("2026-07-01T00:00:00Z").toISOString());
  assert.equal(
    extendExpiry(active, now, -5).toISOString(),
    active.toISOString(),
    "manfiy muddat qisqartirdi",
  );
});

test("composeEntitlements: grant'lar bo'sh → free; yuqori tier g'olib; jimgina almashmaydi", () => {
  const now = D("2026-06-01");
  assert.deepEqual(composeEntitlements([], now), { tier: "free", expiresAt: null });
  const g = [
    { tier: "standart", startsAt: D("2026-05-01"), expiresAt: D("2026-12-01") },
    { tier: "pro", startsAt: D("2026-05-20"), expiresAt: D("2026-06-20") },
  ];
  const e = composeEntitlements(g, now);
  assert.equal(e.tier, "pro");
  assert.equal(e.expiresAt.toISOString(), D("2026-06-20").toISOString());
  // pro tugagach standart qoladi (u yo'qolmagan)
  assert.equal(composeEntitlements(g, D("2026-07-01")).tier, "standart");
});

test("composeEntitlements: muddatsiz grant; tugagan/hali boshlanmagan hisobga olinmaydi", () => {
  const now = D("2026-06-01");
  assert.equal(
    composeEntitlements([{ tier: "pro", startsAt: D("2026-01-01"), expiresAt: null }], now)
      .expiresAt,
    null,
  );
  assert.equal(
    composeEntitlements(
      [{ tier: "pro", startsAt: D("2026-01-01"), expiresAt: D("2026-05-01") }],
      now,
    ).tier,
    "free",
  );
  assert.equal(
    composeEntitlements([{ tier: "pro", startsAt: D("2026-07-01"), expiresAt: null }], now).tier,
    "free",
  );
  assert.equal(
    composeEntitlements([{ tier: "gold", startsAt: D("2026-01-01"), expiresAt: null }], now).tier,
    "free",
  );
});
