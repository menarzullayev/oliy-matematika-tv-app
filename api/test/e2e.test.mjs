/**
 * E2E harness [MP-099] — real Nest serverni ephemeral portda vaqtinchalik DB
 * nusxasi bilan ishga tushiradi va HTTP orqali kritik happy-path'ni tekshiradi:
 *   login (crafted initData) → tests list → start attempt → answer → finish →
 *   sertifikat (cert-eligible) + refresh token rotatsiyasi (reuse rad etiladi).
 *
 * Deterministik: to'g'ri variantlar temp DB'dan Prisma orqali o'qiladi
 * (server javobida `is_correct` oshkor QILINMAYDI — server-only scoring).
 *
 * Ishga tushirish `pnpm --filter @malakapro/api test` ichida — `dist/` build
 * mavjud bo'lishi kerak (test'dan oldin `nest build`).
 */
import { test } from "node:test";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

test("E2E: login → tests → attempt → answer → finish → cert + refresh rotation", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — E2E o'tkazib yuborildi`);
    return;
  }

  const api = await startApi({ portBase: 8000, tag: "e2e" });
  const { BASE, prisma } = api;

  try {
    // 2) Login (crafted initData).
    const {
      access,
      refresh: refresh1,
      H,
    } = await login(BASE, {
      id: 999000111,
      first_name: "E2E",
      language_code: "uz",
    });
    assert.ok(access && refresh1, "access/refresh token berilmadi");

    // 3) Testlar ro'yxati.
    const list = await jget(await fetch(`${BASE}/tests?lang=uz`, { headers: H }));
    assert.equal(list.status, 200);
    assert.ok(list.body.data.length > 0, "seed'da test yo'q");

    // To'g'ri variantli, savoli bor testni tanlaymiz.
    const dbTests = await prisma.test.findMany({
      where: { isDeleted: false },
      include: {
        questions: {
          where: { isDeleted: false },
          include: { options: { where: { isDeleted: false } } },
        },
      },
    });
    const chosen = dbTests.find(
      (x) => x.questions.length > 0 && x.questions.every((q) => q.options.some((o) => o.isCorrect)),
    );
    assert.ok(chosen, "to'g'ri variantli test topilmadi");
    const correctByQ = new Map(
      chosen.questions.map((q) => [q.id, q.options.find((o) => o.isCorrect).id]),
    );

    // 4) Urinish boshlash.
    const start = await jget(
      await fetch(`${BASE}/attempts/start`, {
        method: "POST",
        headers: { ...H, "Content-Type": "application/json" },
        body: JSON.stringify({ testId: chosen.id, lang: "uz" }),
      }),
    );
    assert.equal(start.status, 201, `start: ${JSON.stringify(start.body)}`);
    const attemptId = start.body.data.attemptId;
    // Detalda is_correct sizmasligini tasdiqlaymiz.
    assert.ok(!/is_?correct/i.test(JSON.stringify(start.body)), "is_correct LEAK (xato!)");

    // 5) Har savolga TO'G'RI javob (100% → cert-eligible).
    for (const q of start.body.data.questions) {
      const optionId = correctByQ.get(q.id);
      const a = await jget(
        await fetch(`${BASE}/attempts/${attemptId}/answer`, {
          method: "POST",
          headers: { ...H, "Content-Type": "application/json" },
          body: JSON.stringify({ questionId: q.id, optionId }),
        }),
      );
      assert.equal(a.status, 201);
      // K2 (CBT): oddiy test rejimida to'g'rilik javob paytida YASHIRIN (null) — oracle yo'q.
      // To'g'ri baholash quyida finish natijasi (100%) bilan tasdiqlanadi.
      assert.equal(
        a.body.data.isCorrect,
        null,
        "K2 REGRESSIYA: CBT rejimida to'g'rilik answer() javobida sizdi",
      );
    }

    // 6) Yakunlash → 100%.
    const fin = await jget(
      await fetch(`${BASE}/attempts/${attemptId}/finish`, { method: "POST", headers: H }),
    );
    assert.equal(fin.status, 201);
    assert.equal(
      fin.body.data.percentage,
      100,
      `kutilgan 100%, keldi ${fin.body.data.percentage}%`,
    );
    assert.equal(fin.body.data.status, "completed");

    // 7) Cert-eligible: o'tgan urinishga sertifikat beriladi.
    const cert = await jget(
      await fetch(`${BASE}/certificates`, {
        method: "POST",
        headers: { ...H, "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId }),
      }),
    );
    assert.equal(cert.status, 201, `cert: ${JSON.stringify(cert.body)}`);
    assert.ok(cert.body.data.code?.startsWith("MP-"), "sertifikat kodi noto'g'ri");

    // 8) Refresh token rotatsiyasi [MP-088]: yangi token beriladi, eskisi bekor.
    const ref1 = await jget(
      await fetch(`${BASE}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: refresh1 }),
      }),
    );
    assert.equal(ref1.status, 201, `refresh#1: ${JSON.stringify(ref1.body)}`);
    const refresh2 = ref1.body.data.refreshToken;
    assert.notEqual(refresh2, refresh1, "refresh rotatsiya qilinmadi (bir xil token)");

    // Eski refreshni QAYTA ishlatish → RAD (reuse detection).
    const reuse = await jget(
      await fetch(`${BASE}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: refresh1 }),
      }),
    );
    assert.equal(
      reuse.status,
      401,
      `eski refresh qayta ishlatildi (kutilgan 401): ${JSON.stringify(reuse.body)}`,
    );
  } finally {
    await api.stop();
  }
});
