/**
 * Checkout E2E — REQ-003: narx serverda (quote), promo band/qaytarish, snapshot muddat, atomik tasdiq.
 * Haqiqiy pul YO'Q: P2P "manual" provayder, chek yo'q; faqat PaymentRequest yozuvlari.
 */
import { test } from "node:test";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

const send = (BASE, H) => (method, path, body) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { ...H, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(jget);
const data = (r) => r.body.data ?? r.body;

test("Checkout: server narxi, promo reserve/release, snapshot muddat, ikki marta tasdiqlash yo'q", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 10100, tag: "checkout" });
  const { BASE, prisma } = api;
  try {
    const AID = 999001100;
    await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" });
    await prisma.user.updateMany({ where: { telegramId: String(AID) }, data: { role: "admin" } });
    const A = send(
      BASE,
      (await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" })).H,
    );
    const u1 = await login(BASE, { id: 999001101, first_name: "U1", language_code: "uz" });
    const U = send(BASE, u1.H);
    const U2 = send(
      BASE,
      (await login(BASE, { id: 999001102, first_name: "U2", language_code: "uz" })).H,
    );
    const user1 = await prisma.user.findUnique({ where: { telegramId: "999001101" } });

    // tarif va promolar
    const plan = {
      code: "pro-45",
      kind: "subscription",
      name: "Pro 45 kun",
      amount: 100000,
      durationDays: 45,
      tier: "pro",
    };
    assert.equal((await A("POST", "/admin/pricing/plans", plan)).status, 201);
    assert.equal(
      (await A("PATCH", "/admin/pricing/plans/pro-45/status", { status: "active" })).status,
      200,
    );
    assert.equal(
      (
        await A("POST", "/admin/pricing/plans", {
          code: "free-gate",
          kind: "freemium_gate",
          name: "Gate",
          amount: 0,
          tier: "free",
        })
      ).status,
      201,
    );
    await A("PATCH", "/admin/pricing/plans/free-gate/status", { status: "active" });
    assert.equal(
      (await A("POST", "/admin/pricing/promos", { code: "HALF", percentOff: 50, maxUses: 1 }))
        .status,
      201,
    );
    assert.equal(
      (await A("POST", "/admin/pricing/promos", { code: "TEN", percentOff: 10 })).status,
      201,
    );

    // client summani/muddatni belgilay olmaydi — server quote ishlatadi
    const r1 = await U("POST", "/payment/requests", {
      planCode: "pro-45",
      tier: "standart",
      amount: 1,
      durationDays: 9999,
    });
    assert.equal(r1.status, 201, JSON.stringify(r1.body));
    assert.equal(data(r1).tier, "pro", "client tier'i qabul qilindi");
    assert.equal(data(r1).amount, 100000, "client summasi qabul qilindi");
    const row1 = await prisma.paymentRequest.findUnique({ where: { id: data(r1).id } });
    assert.equal(row1.durationDays, 45);
    assert.equal(row1.listPrice, 100000);

    // free/0 so'mlik tarif va noma'lum tarif/promo rad
    assert.equal(
      (await U("POST", "/payment/requests", { planCode: "free-gate" })).status,
      400,
      "0 so'mlik/free tarif o'tdi",
    );
    assert.equal((await U("POST", "/payment/requests", { planCode: "yoq" })).status, 404);
    assert.equal(
      (await U("POST", "/payment/requests", { planCode: "pro-45", promoCode: "NOPE" })).status,
      400,
      "yaroqsiz promo jim e'tiborsiz qoldi",
    );

    // promo band qilish: HALF (maxUses 1) — birinchi foydalanuvchi oladi, ikkinchisi rad
    const r2 = await U2("POST", "/payment/requests", { planCode: "pro-45", promoCode: "HALF" });
    assert.equal(r2.status, 201, JSON.stringify(r2.body));
    assert.equal(data(r2).amount, 50000);
    assert.equal((await prisma.pricingPromo.findUnique({ where: { code: "HALF" } })).usedCount, 1);
    const r3 = await U("POST", "/payment/requests", { planCode: "pro-45", promoCode: "HALF" });
    assert.equal(r3.status, 400, "limit tugagan promo qayta ishlatildi");
    assert.equal((await prisma.pricingPromo.findUnique({ where: { code: "HALF" } })).usedCount, 1);

    // rad etilsa promo qaytadi
    assert.equal(
      (
        await A("PATCH", `/admin/payment-requests/${data(r2).id}`, {
          status: "rejected",
          note: "yo'q",
        })
      ).status,
      200,
    );
    assert.equal(
      (await prisma.pricingPromo.findUnique({ where: { code: "HALF" } })).usedCount,
      0,
      "rad etilgan to'lov promo'ni qaytarmadi",
    );
    assert.equal(
      (await A("PATCH", `/admin/payment-requests/${data(r2).id}`, { status: "rejected" })).status,
      400,
      "ikki marta rad etildi",
    );
    assert.equal(
      (await prisma.pricingPromo.findUnique({ where: { code: "HALF" } })).usedCount,
      0,
      "promo ikki marta qaytarildi (manfiyga tushdi)",
    );

    // tarif keyin o'zgarsa ham snapshot muddat amal qiladi
    assert.equal(
      (await A("PUT", "/admin/pricing/plans/pro-45", { durationDays: 3650 })).status,
      200,
    );

    // parallel ikki tasdiq -> faqat bittasi o'tadi, obuna bir marta uzayadi
    const id1 = data(r1).id;
    const [a, b] = await Promise.all([
      A("PATCH", `/admin/payment-requests/${id1}`, { status: "approved" }),
      A("PATCH", `/admin/payment-requests/${id1}`, { status: "approved" }),
    ]);
    assert.deepEqual(
      [a.status, b.status].sort(),
      [200, 400],
      `parallel tasdiq: ${a.status}/${b.status}`,
    );
    const subs = await prisma.subscription.findMany({ where: { userId: user1.id } });
    assert.equal(subs.length, 1);
    const days = (subs[0].expiresAt.getTime() - Date.now()) / 86_400_000;
    assert.ok(
      days > 44 && days < 46,
      `muddat snapshot'dan 45 kun bo'lishi kerak, chiqdi ${days.toFixed(1)}`,
    );

    // qayta sotib olish uzaytiradi (ikki hisoblanmaydi): yana 45 kun ~ 90
    const r4 = await U("POST", "/payment/requests", { planCode: "pro-45" });
    assert.equal(r4.status, 201, JSON.stringify(r4.body));
    // (tarif 3650 ga o'zgargan, lekin yangi so'rov yangi quote -> 3650; shuning uchun eski snapshotni tekshirdik yuqorida)
    assert.equal(
      (await prisma.paymentRequest.findUnique({ where: { id: data(r4).id } })).durationDays,
      3650,
    );

    // eski oqim (planCode'siz) o'zgarmagan
    const legacy = await U2("POST", "/payment/requests", { tier: "standart" });
    assert.equal(legacy.status, 201);
    assert.equal(
      (await prisma.paymentRequest.findUnique({ where: { id: data(legacy).id } })).planCode,
      null,
    );
  } finally {
    await api.stop();
  }
});
