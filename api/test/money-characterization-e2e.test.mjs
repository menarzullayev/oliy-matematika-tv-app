/**
 * Money characterization (before the Y1-1 move): checkout and price, promo reserve and release, approval and
 * rejection, paid-tier guard, solver quota. Expected values are what the current code does; the move must keep them.
 */
import { test } from "vitest";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

const DAY = 86_400_000;
// 1x1 PNG: passes detectImage without any provider call.
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const client = (BASE, H) => (method, path, body) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { ...H, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(jget);
const payload = (r) => r.body.data ?? r.body;

test("Money: checkout, promo reserve/release, approve/reject, paid-tier guard, solver quota", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 9840, tag: "money-char" });
  const { BASE, prisma } = api;
  try {
    const plan = (code, over = {}) =>
      prisma.pricingPlan.create({
        data: {
          code,
          kind: "subscription",
          name: code,
          amount: 50000,
          durationDays: 30,
          tier: "standart",
          status: "active",
          ...over,
        },
      });
    await plan("std-m");
    await plan("free-p", { tier: "free", amount: 0 });

    // Admin: login, promote, login again so the token carries the role.
    const AID = 999001000;
    await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" });
    await prisma.user.updateMany({ where: { telegramId: String(AID) }, data: { role: "admin" } });
    const admin = client(
      BASE,
      (await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" })).H,
    );

    const userClient = async (id) => {
      const { H } = await login(BASE, { id, first_name: "U", language_code: "uz" });
      const row = await prisma.user.findFirst({ where: { telegramId: String(id) } });
      return { c: client(BASE, H), uid: row.id };
    };

    // 1) checkout by planCode only, with a promo: server prices it, snapshot is stored
    await prisma.pricingPromo.create({ data: { code: "PROMO1", percentOff: 10, maxUses: 5 } });
    const A = await userClient(999001001);
    const ck = await A.c("POST", "/payment/requests", { planCode: "std-m", promoCode: "promo1" });
    assert.equal(ck.status, 201, JSON.stringify(ck.body));
    assert.deepEqual(Object.keys(payload(ck)).sort(), [
      "amount",
      "createdAt",
      "hasReceipt",
      "id",
      "status",
      "tier",
    ]);
    assert.equal(payload(ck).amount, 45000);
    assert.equal(payload(ck).tier, "standart");
    assert.equal(payload(ck).status, "pending");
    const row1 = await prisma.paymentRequest.findUnique({ where: { id: payload(ck).id } });
    assert.deepEqual(
      [row1.planCode, row1.promoCode, row1.listPrice, row1.durationDays],
      ["std-m", "PROMO1", 50000, 30],
    );
    assert.equal(
      (await prisma.pricingPromo.findUnique({ where: { code: "PROMO1" } })).usedCount,
      1,
    );

    // 2) promo reserve: two parallel checkouts on a one-use promo -> exactly one 201, one 400
    await prisma.pricingPromo.create({ data: { code: "PROMO2", percentOff: 10, maxUses: 1 } });
    const B = await userClient(999001002);
    const C = await userClient(999001003);
    const par = await Promise.all([
      B.c("POST", "/payment/requests", { planCode: "std-m", promoCode: "PROMO2" }),
      C.c("POST", "/payment/requests", { planCode: "std-m", promoCode: "PROMO2" }),
    ]);
    assert.deepEqual(par.map((r) => r.status).sort(), [201, 400]);
    const loser = par.find((r) => r.status === 400);
    assert.ok(
      ["Promo kod limiti tugagan", "Promo kod yaroqsiz"].includes(
        payload(loser).message ?? payload(loser),
      ),
      JSON.stringify(loser.body),
    );
    assert.equal(
      await prisma.paymentRequest.count({ where: { promoCode: "PROMO2" } }),
      1,
      "a failed reserve left a request row",
    );

    // 3) expired promo is refused at quote time
    await prisma.pricingPromo.create({
      data: { code: "OLD1", percentOff: 10, expiresAt: new Date(Date.now() - DAY) },
    });
    const exp = await A.c("POST", "/payment/requests", { planCode: "std-m", promoCode: "OLD1" });
    assert.equal(exp.status, 400);
    assert.equal(payload(exp).message ?? payload(exp), "Promo kod yaroqsiz");

    // 4) reject releases the promo
    const rej = await A.c("POST", "/payment/requests", { planCode: "std-m", promoCode: "PROMO1" });
    assert.equal(rej.status, 201);
    assert.equal(
      (await prisma.pricingPromo.findUnique({ where: { code: "PROMO1" } })).usedCount,
      2,
    );
    const rr = await admin("PATCH", `/admin/payment-requests/${payload(rej).id}`, {
      status: "rejected",
    });
    assert.equal(rr.status, 200, JSON.stringify(rr.body));
    assert.deepEqual(Object.keys(payload(rr)).sort(), ["id", "status"]);
    assert.equal(
      (await prisma.pricingPromo.findUnique({ where: { code: "PROMO1" } })).usedCount,
      1,
    );

    // 5) approve a new subscription: subscription row, isPremium, response keys
    const E = await userClient(999001005);
    const e1 = await E.c("POST", "/payment/requests", { planCode: "std-m" });
    const ap = await admin("PATCH", `/admin/payment-requests/${payload(e1).id}`, {
      status: "approved",
    });
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    assert.deepEqual(Object.keys(payload(ap)).sort(), [
      "expiresAt",
      "id",
      "status",
      "subscriptionId",
      "tier",
    ]);
    const subs = await prisma.subscription.findMany({ where: { userId: E.uid } });
    assert.equal(subs.length, 1);
    assert.equal(subs[0].status, "active");
    assert.ok(Math.abs(subs[0].expiresAt.getTime() - (Date.now() + 30 * DAY)) < 60_000);
    assert.equal((await prisma.user.findUnique({ where: { id: E.uid } })).isPremium, true);

    // 6) approve extends an existing active subscription from its current expiry
    const F = await userClient(999001006);
    const oldExpiry = new Date(Date.now() + 10 * DAY);
    const existing = await prisma.subscription.create({
      data: { userId: F.uid, tier: "standart", expiresAt: oldExpiry, status: "active" },
    });
    const f1 = await F.c("POST", "/payment/requests", { planCode: "std-m" });
    const fa = await admin("PATCH", `/admin/payment-requests/${payload(f1).id}`, {
      status: "approved",
    });
    assert.equal(fa.status, 200);
    assert.equal(payload(fa).subscriptionId, existing.id, "a new subscription was created instead");
    const after = await prisma.subscription.findUnique({ where: { id: existing.id } });
    assert.equal(after.expiresAt.getTime(), oldExpiry.getTime() + 30 * DAY);

    // 7) repeat approval is refused and changes nothing
    const again = await admin("PATCH", `/admin/payment-requests/${payload(f1).id}`, {
      status: "approved",
    });
    assert.equal(again.status, 400);
    assert.equal(payload(again).message ?? payload(again), "So'rov allaqachon ko'rib chiqilgan");
    assert.equal(
      (await prisma.subscription.findUnique({ where: { id: existing.id } })).expiresAt.getTime(),
      after.expiresAt.getTime(),
    );

    // 8) paid-tier guard and unknown plan
    const G = await userClient(999001007);
    const free = await G.c("POST", "/payment/requests", { planCode: "free-p" });
    assert.equal(free.status, 400);
    assert.equal(
      payload(free).message ?? payload(free),
      "Bu tarif pullik tarif emas (standart | pro)",
    );
    assert.equal((await G.c("POST", "/payment/requests", { planCode: "nope" })).status, 404);

    // 9) solver quota: counted statuses fill the free limit; a failed attempt does not count
    const H = await userClient(999001008);
    for (let i = 0; i < 3; i++) {
      await prisma.solveLog.create({ data: { userId: H.uid, status: "solved" } });
    }
    const quota = await H.c("POST", "/solver/solve", { imageBase64: PNG });
    assert.equal(quota.status, 429, JSON.stringify(quota.body));
    // The exception filter keeps only the message; tier and limit are not sent to the client.
    assert.equal(payload(quota).message ?? payload(quota), "Kunlik limit tugadi");
    // user E has no solve log: its attempt is not refused by quota, and any log it writes is not "solved"
    const tryOnce = await E.c("POST", "/solver/solve", { imageBase64: PNG });
    assert.notEqual(tryOnce.status, 429, "a fresh user is refused by quota");
    const logs = await prisma.solveLog.findMany({ where: { userId: E.uid } });
    assert.ok(logs.every((l) => l.status !== "solved"));
  } finally {
    await api.stop();
  }
});
