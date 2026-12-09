/**
 * Yaxlitlik E2E — 2026-07-10 qayta-auditda topilgan IKKI KRITIK ekspluatatsiya
 * qayta paydo bo'lmasligi uchun doimiy qorovul. Ikkalasi ham jonli tizimda
 * tasdiqlangan edi, shuning uchun tekshiruv real HTTP + real DB orqali boradi.
 *
 *   K1 — javob qulfi. Baholanadigan non-CBT testda answer() har submit'da
 *        isCorrect qaytarardi va oxirgi javob sanalardi → A→B→C→to'g'ri
 *        ketma-ketligi bilan kafolatlangan 100% (soxta sertifikat, reyting).
 *        Endi: birinchi javob qulflanadi, boshqa variant 400 bilan rad etiladi,
 *        AYNI variant idempotent (tarmoq qayta-urinishi buzilmasin).
 *
 *   K2 — CBT kaliti imtihon PAYTIDA sizishi. Xatolar banki tugallanmagan
 *        urinishlarning loglarini ham o'qirdi → CBT'da savolni belgilab,
 *        "Xatolar mashqi"ni ochib, to'g'ri javobni bilib olish mumkin edi.
 *        Endi: bank faqat status='completed' urinishlardan yig'iladi.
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

/** Savollari va to'g'ri variantlari bor testni tanlash + to'g'ri variant xaritasi. */
function pickTest(dbTests, predicate) {
  const t = dbTests.find(
    (x) =>
      predicate(x) &&
      x.questions.length > 1 &&
      x.questions.every((q) => q.options.some((o) => o.isCorrect)),
  );
  if (!t) return null;
  return {
    test: t,
    correctOf: (q) => q.options.find((o) => o.isCorrect).id,
    wrongOf: (q) => q.options.find((o) => !o.isCorrect).id,
  };
}

test("Yaxlitlik: K1 javob qulfi + K2 CBT kalit sizmasligi", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }

  const api = await startApi({ portBase: 9000, tag: "integ" });
  const { BASE, prisma } = api;

  try {
    const dbTests = await prisma.test.findMany({
      where: { isDeleted: false },
      include: {
        questions: {
          where: { isDeleted: false },
          include: { options: { where: { isDeleted: false } } },
        },
      },
    });

    // ─────────── K1: non-CBT baholanadigan testda javob qulfi ───────────
    const graded = pickTest(dbTests, (x) => x.kind === "test" || x.kind === "sinov");
    assert.ok(graded, "seed'da 2+ savolli non-CBT test topilmadi");
    // Paywall bu testning mavzusi emas — temp DB'da bepul qilamiz.
    await prisma.test.update({
      where: { id: graded.test.id },
      data: { tier: "free", isActive: true },
    });

    const u1 = await login(BASE, { id: 999000201, first_name: "K1", language_code: "uz" });
    const post1 = POST(BASE, u1.H);

    const start1 = await post1("/attempts/start", { testId: graded.test.id, lang: "uz" });
    assert.equal(start1.status, 201, `start: ${JSON.stringify(start1.body)}`);
    const a1 = start1.body.data.attemptId;

    const q1 = graded.test.questions[0];
    const wrong = graded.wrongOf(q1);
    const right = graded.correctOf(q1);

    // 1-javob: XATO (non-CBT'da natija darhol oshkor — mashq qilish uchun).
    const first = await post1(`/attempts/${a1}/answer`, { questionId: q1.id, optionId: wrong });
    assert.equal(first.status, 201);
    assert.equal(first.body.data.isCorrect, false, "xato variant to'g'ri deb baholandi");

    // AYNI variantni qayta yuborish — idempotent (tarmoq retry'si buzilmasin) [T5].
    const retry = await post1(`/attempts/${a1}/answer`, { questionId: q1.id, optionId: wrong });
    assert.equal(
      retry.status,
      201,
      "bir xil javobni qayta yuborish rad etildi (tarmoq retry buziladi)",
    );
    assert.equal(retry.body.data.isCorrect, false);

    // K1 EKSPLUATATSIYASI: boshqa variantga "tuzatish" → RAD ETILADI.
    const cheat = await post1(`/attempts/${a1}/answer`, { questionId: q1.id, optionId: right });
    assert.equal(
      cheat.status,
      400,
      "K1 REGRESSIYA: javobni o'zgartirishga ruxsat berildi (kafolatlangan 100%)",
    );

    // Bitta savolga bitta log — dedupe DB darajasida (@@unique).
    const logs = await prisma.answerLog.count({ where: { attemptId: a1, questionId: q1.id } });
    assert.equal(logs, 1, `bitta savolga ${logs} ta log — @@unique yo'qolgan`);

    const fin1 = await post1(`/attempts/${a1}/finish`);
    assert.equal(fin1.status, 201);
    assert.equal(fin1.body.data.score, 0, "birinchi (xato) javob saqlanmadi — qulf ishlamadi");
    assert.ok(fin1.body.data.percentage < 100, "qayta-javob bilan 100% olindi");

    // ─────────── K2: CBT javob kaliti imtihon paytida sizmaydi ───────────
    const cbt = pickTest(dbTests, (x) => x.kind === "attestatsiya" || x.kind === "max20");
    assert.ok(cbt, "seed'da 2+ savolli CBT test topilmadi");
    await prisma.test.update({
      where: { id: cbt.test.id },
      data: { tier: "free", isActive: true },
    });

    // Yangi foydalanuvchi — banki toza bo'lsin.
    const u2 = await login(BASE, { id: 999000202, first_name: "K2", language_code: "uz" });
    const post2 = POST(BASE, u2.H);
    const mistakesOf = async () =>
      (await jget(await fetch(`${BASE}/practice/mistakes?lang=uz`, { headers: u2.H }))).body.data;

    assert.equal((await mistakesOf()).total, 0, "yangi foydalanuvchining xatolar banki bo'sh emas");

    const start2 = await post2("/attempts/start", { testId: cbt.test.id, lang: "uz" });
    assert.equal(start2.status, 201, `CBT start: ${JSON.stringify(start2.body)}`);
    const a2 = start2.body.data.attemptId;
    assert.equal(
      start2.body.data.revealAnswers,
      false,
      "CBT'da revealAnswers=false bo'lishi kerak",
    );

    const cq = cbt.test.questions[0];
    const cbtAns = await post2(`/attempts/${a2}/answer`, {
      questionId: cq.id,
      optionId: cbt.wrongOf(cq),
    });
    assert.equal(cbtAns.status, 201);
    assert.equal(
      cbtAns.body.data.isCorrect,
      null,
      "CBT javobida isCorrect oshkor bo'ldi (yakungacha yashirin bo'lishi kerak)",
    );

    // K2 EKSPLUATATSIYASI: imtihon HALI davom etyapti — bank bo'sh qolishi shart.
    const midExam = await mistakesOf();
    assert.equal(
      midExam.total,
      0,
      `K2 REGRESSIYA: tugallanmagan CBT savoli xatolar bankiga tushdi (${midExam.total}) — kalit sizadi`,
    );
    assert.ok(
      !midExam.items.some((i) => i.questionId === cq.id),
      "K2 REGRESSIYA: CBT savoli imtihon paytida bankda ko'rindi",
    );

    // Takrorlash navbati ham imtihon paytida to'lmasligi kerak.
    const revStart = await post2("/practice/review/start", { lang: "uz" });
    assert.equal(revStart.status, 400, "tugallanmagan CBT xatosi takrorlash navbatiga qo'yildi");

    // Yakunlangach — xato savol bankka QO'SHILADI (o'rganish oqimi tirik qoladi).
    const fin2 = await post2(`/attempts/${a2}/finish`);
    assert.equal(fin2.status, 201);
    const afterExam = await mistakesOf();
    assert.ok(
      afterExam.items.some((i) => i.questionId === cq.id),
      "yakunlangandan keyin xato savol bankka qo'shilmadi (deferred enqueue ishlamadi)",
    );
  } finally {
    await api.stop();
  }
});
