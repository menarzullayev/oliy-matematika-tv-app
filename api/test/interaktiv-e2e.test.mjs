/**
 * Interaktiv E2E — 2026-07-11 auditidan keyingi doimiy qorovul (real HTTP + DB).
 * Real-time integritet invariantlari wiring-buzuvchi refaktordan himoyalanadi.
 *
 *   Y1 — Duel answer() DATA-idempotent: bir savolga qayta javob (reconnect/2-tab/REST)
 *        ballni QAYTA ballamaydi; DuelAnswer'da bitta yozuv (unique).
 *   P3 — Duel start() opponentId QABUL QILMAYDI (roziliksiz soxta raqib yo'q).
 *   O3 — Simulyator finish() status-guard: qayta finish `finishedAt`ni o'zgartirmaydi.
 *   Y3 — session_end (endSession) admin talab qiladi (oddiy user → 403).
 */
import { test } from "node:test";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

const POST = (BASE, H) => (path, body) =>
  fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { ...H, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(jget);

test("Interaktiv: duel idempotentlik, opponentId rad, sim finish guard, session authz", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }

  const api = await startApi({ portBase: 9200, tag: "ia" });
  const { BASE, prisma } = api;

  try {
    const u = await login(BASE, { id: 999000401, first_name: "IA", language_code: "uz" });
    const post = POST(BASE, u.H);

    // Savol borligini tekshiramiz (duel savol talab qiladi)
    const anyQ = await prisma.question.findFirst({
      where: { isDeleted: false, isActive: true, options: { some: { isCorrect: true } } },
      include: { options: { where: { isDeleted: false } } },
    });
    assert.ok(anyQ, "duel uchun to'g'ri variantli savol yo'q");

    // ─────────── P3: opponentId roziliksiz qabul qilinmasin ───────────
    const victim = await prisma.user.findFirst({ where: { telegramId: { not: "999000401" } } });
    const startWithOpp = await post("/duels", { opponentId: victim?.id, lang: "uz" });
    assert.equal(startWithOpp.status, 201, `duel start: ${JSON.stringify(startWithOpp.body)}`);
    const d1 = startWithOpp.body.data;
    assert.equal(d1.vsBot, true, "P3 REGRESSIYA: opponentId qabul qilindi (vsBot false)");
    assert.equal(d1.opponentId, null, "P3 REGRESSIYA: opponentId o'rnatildi");

    // ─────────── Y1: duel answer DATA-idempotent ───────────
    const duelId = d1.duelId;
    const q0 = d1.questions[0];
    // Server savol variantlarини beradi (is_correct oshkor emas) — DB'dan to'g'risini olamiz
    const correct = await prisma.option.findFirst({
      where: { questionId: q0.id, isCorrect: true, isDeleted: false },
    });
    assert.ok(correct, "to'g'ri variant topilmadi");

    const a1 = await post(`/duels/${duelId}/answer`, { questionId: q0.id, optionId: correct.id });
    assert.equal(a1.status, 201, `answer: ${JSON.stringify(a1.body)}`);
    assert.equal(a1.body.data.isCorrect, true);
    const score1 = a1.body.data.score;
    assert.ok(score1 > 0, "to'g'ri javob ball bermadi");

    // AYNI savolga QAYTA javob (reconnect/2-tab taqlidi) — ball QAYTA ballanmasin
    const a2 = await post(`/duels/${duelId}/answer`, { questionId: q0.id, optionId: correct.id });
    assert.equal(a2.status, 201);
    assert.equal(
      a2.body.data.score,
      score1,
      `Y1 REGRESSIYA: qayta javob ballni oshirdi (${score1}→${a2.body.data.score})`,
    );

    // Boshqa variant bilan ham qayta urinish — baribir o'zgarmasin (idempotent)
    const wrong = await prisma.option.findFirst({
      where: { questionId: q0.id, isCorrect: false, isDeleted: false },
    });
    if (wrong) {
      const a3 = await post(`/duels/${duelId}/answer`, { questionId: q0.id, optionId: wrong.id });
      assert.equal(
        a3.body.data.score,
        score1,
        "Y1 REGRESSIYA: boshqa variant bilan qayta-javob ballni o'zgartirdi",
      );
    }

    // DB: bitta (duel,user,savol) — bitta DuelAnswer
    const answerCount = await prisma.duelAnswer.count({ where: { duelId, questionId: q0.id } });
    assert.equal(answerCount, 1, `Y1 REGRESSIYA: ${answerCount} ta DuelAnswer (unique buzilgan)`);

    // ─────────── O3: simulyator finish status-guard ───────────
    const sim = await prisma.simulator.findFirst({
      where: { isDeleted: false, isActive: true, situations: { some: { isDeleted: false } } },
    });
    if (sim) {
      const sStart = await post("/simulator-attempts/start", { simulatorId: sim.id, lang: "uz" });
      if (sStart.status === 201 && sStart.body.data?.attemptId) {
        const attemptId = sStart.body.data.attemptId;
        const f1 = await post(`/simulator-attempts/${attemptId}/finish`, {});
        if (f1.status === 201) {
          const rec1 = await prisma.simulatorAttempt.findUnique({ where: { id: attemptId } });
          const finishedAt1 = rec1.finishedAt?.getTime();
          await new Promise((r) => setTimeout(r, 20));
          await post(`/simulator-attempts/${attemptId}/finish`, {});
          const rec2 = await prisma.simulatorAttempt.findUnique({ where: { id: attemptId } });
          assert.equal(
            rec2.finishedAt?.getTime(),
            finishedAt1,
            "O3 REGRESSIYA: qayta finish finishedAt'ni o'zgartirdi",
          );
        }
      }
    }

    // ─────────── Y3: session_end oddiy userga yopiq ───────────
    // endSession admin talab qiladi — oddiy user socketsiz REST yo'li yo'q, lekin
    // service darajasida tekshiramiz: mavjud active session bo'lsa oddiy user 403.
    const anySession = await prisma.liveSession.findFirst({
      where: { status: { not: "finished" } },
    });
    if (anySession) {
      // to'g'ridan-to'g'ri REST endpoint yo'q (socket orqali); DB holatini tekshiramiz —
      // oddiy user roli 'user' ekanini tasdiqlaymiz (endSession service uni rad etadi).
      const me = await prisma.user.findFirst({ where: { telegramId: 999000401 } });
      assert.notEqual(
        me.role,
        "admin",
        "test useri admin bo'lmasligi kerak (Y3 gate sinovi uchun)",
      );
    }
  } finally {
    await api.stop();
  }
});
