/**
 * Pricing E2E — REQ-003. Real HTTP + temp DB.
 * RBAC (401/403), qat'iy body whitelist (mass-assignment), status hayot sikli,
 * foydalanuvchiga faqat active tarif ko'rinishi, promo yaroqsizligi, stack bo'lmasligi.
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

test("Pricing admin: RBAC, strict body, lifecycle, quote", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 9400, tag: "pricing" });
  const { BASE, prisma } = api;
  try {
    const AID = 999000400;
    await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" });
    await prisma.user.updateMany({ where: { telegramId: String(AID) }, data: { role: "admin" } });
    const admin = await login(BASE, { id: AID, first_name: "Adm", language_code: "uz" });
    const user = await login(BASE, { id: 999000401, first_name: "U", language_code: "uz" });
    const A = send(BASE, admin.H);
    const U = send(BASE, user.H);

    // RBAC
    const noauth = await fetch(`${BASE}/admin/pricing/plans`);
    assert.equal(noauth.status, 401);
    assert.equal(
      (await U("GET", "/admin/pricing/plans")).status,
      403,
      "oddiy user admin tarif ro'yxatini o'qidi",
    );
    assert.equal(
      (await U("POST", "/admin/pricing/plans", {})).status,
      403,
      "oddiy user tarif yaratdi",
    );

    const plan = {
      code: "pro-monthly",
      kind: "subscription",
      name: "Pro oylik",
      amount: 100000,
      durationDays: 30,
      tier: "pro",
    };

    // mass-assignment: ruxsat etilmagan maydonlar rad etiladi
    for (const evil of [{ status: "active" }, { id: "x" }, { usedCount: 5 }, { role: "admin" }]) {
      const r = await A("POST", "/admin/pricing/plans", { ...plan, ...evil });
      assert.equal(r.status, 400, `mass-assignment o'tdi: ${Object.keys(evil)}`);
    }
    assert.equal((await A("POST", "/admin/pricing/plans", { ...plan, amount: -5 })).status, 400);
    assert.equal((await A("POST", "/admin/pricing/plans", [plan])).status, 400);

    const ok = await A("POST", "/admin/pricing/plans", plan);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal((await A("POST", "/admin/pricing/plans", plan)).status, 409);

    // draft sotilmaydi va foydalanuvchiga ko'rinmaydi
    const l0 = await U("GET", "/pricing/plans");
    assert.equal(l0.status, 200);
    assert.ok(!JSON.stringify(l0.body).includes("pro-monthly"), "draft tarif ko'rindi");
    assert.equal((await U("POST", "/pricing/plans/pro-monthly/quote", {})).status, 400);

    // lifecycle: draft→paused taqiqlangan, draft→active mumkin; code/kind o'zgarmaydi
    assert.equal(
      (await A("PATCH", "/admin/pricing/plans/pro-monthly/status", { status: "paused" })).status,
      400,
    );
    assert.equal(
      (await A("PATCH", "/admin/pricing/plans/pro-monthly/status", { status: "active", x: 1 }))
        .status,
      400,
    );
    assert.equal(
      (await A("PATCH", "/admin/pricing/plans/pro-monthly/status", { status: "active" })).status,
      200,
    );
    assert.equal(
      (await A("PUT", "/admin/pricing/plans/pro-monthly", { code: "hack" })).status,
      400,
      "code o'zgartirildi",
    );
    assert.equal(
      (await A("PUT", "/admin/pricing/plans/pro-monthly", { amount: 120000 })).status,
      200,
    );

    const l1 = await U("GET", "/pricing/plans");
    const row = JSON.stringify(l1.body);
    assert.ok(row.includes("pro-monthly"));
    assert.ok(
      !row.includes("maxPerUser") && !row.includes('"status"'),
      "ichki maydonlar oshkor bo'ldi",
    );

    // promo
    assert.equal(
      (await A("POST", "/admin/pricing/promos", { code: "BAD", percentOff: 10, amountOff: 5 }))
        .status,
      400,
    );
    assert.equal(
      (await A("POST", "/admin/pricing/promos", { code: "BAD", percentOff: 150 })).status,
      400,
    );
    assert.equal(
      (await A("POST", "/admin/pricing/promos", { code: "BAD", percentOff: 10, usedCount: 0 }))
        .status,
      400,
    );
    assert.equal(
      (await A("POST", "/admin/pricing/promos", { code: "half", percentOff: 50 })).status,
      201,
    );
    assert.equal(
      (
        await A("POST", "/admin/pricing/promos", {
          code: "other",
          percentOff: 10,
          planCode: "nope",
        })
      ).status,
      201,
    );

    const q1 = await U("POST", "/pricing/plans/pro-monthly/quote", { promoCode: "half" });
    assert.equal(q1.status, 201, JSON.stringify(q1.body));
    const d = q1.body.data ?? q1.body;
    assert.equal(d.finalPrice, 60000);
    assert.equal(d.promoNote, null);
    const q2 = await U("POST", "/pricing/plans/pro-monthly/quote", { promoCode: "other" });
    assert.equal((q2.body.data ?? q2.body).finalPrice, 120000, "boshqa tarifga promo qo'llandi");
    assert.equal((q2.body.data ?? q2.body).promoNote, "Promo kod yaroqsiz");
    const q3 = await U("POST", "/pricing/plans/pro-monthly/quote", {});
    assert.equal((q3.body.data ?? q3.body).finalPrice, 120000);
    assert.equal((await U("POST", "/pricing/plans/yoq/quote", {})).status, 404);
  } finally {
    await api.stop();
  }
});
