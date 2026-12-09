/**
 * Rasch E2E — REQ-002. Real HTTP + real (vaqtinchalik) DB.
 * Tekshiriladi: egalik (403), autentifikatsiya (401), tugallanmagan urinish (400),
 * kalibrlash yetarli bo'lganda ishonchli natija + to'liq tushuntirish, qiyin savolga
 * to'g'ri javob ko'proq ball berishi, kalibrlash yetarli bo'lmaganda halol "ishonchsiz" holat.
 */
import { test } from "node:test";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

const post = (BASE, H) => (path, body) =>
  fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { ...H, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(jget);

test("Rasch: egalik, auth, ishonchlilik va qiyinlik vazni", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  process.env.RASCH_MIN_N = "5";
  const api = await startApi({ portBase: 9300, tag: "rasch" });
  const { BASE, prisma } = api;
  try {
    const tests = await prisma.test.findMany({
      where: { isDeleted: false, kind: { in: ["test", "sinov"] } },
      include: {
        questions: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { options: { where: { isDeleted: false } } },
        },
      },
    });
    const tst = tests.find(
      (x) =>
        x.questions.length >= 3 && x.questions.every((q) => q.options.some((o) => o.isCorrect)),
    );
    assert.ok(tst, "seed'da 3+ savolli test topilmadi");
    await prisma.test.update({ where: { id: tst.id }, data: { tier: "free", isActive: true } });
    const qs = tst.questions.slice(0, 3); // q0 oson (hamma topadi), q2 qiyin (faqat bittasi topadi)
    const right = (q) => q.options.find((o) => o.isCorrect).id;
    const wrong = (q) => q.options.find((o) => !o.isCorrect).id;

    // 6 foydalanuvchi: U0 hammasini topadi; U1..U5 q0 ni topadi, q1 ni yarmi, q2 ni hech kim
    const users = [];
    for (let i = 0; i < 6; i++)
      users.push(
        await login(BASE, { id: 999000300 + i, first_name: "R" + i, language_code: "uz" }),
      );
    const attempts = [];
    for (let i = 0; i < users.length; i++) {
      const p = post(BASE, users[i].H);
      const st = await p("/attempts/start", { testId: tst.id, lang: "uz" });
      assert.equal(st.status, 201, JSON.stringify(st.body));
      const id = st.body.data.attemptId;
      const pattern = i === 0 ? [true, true, true] : [true, i % 2 === 0, false];
      for (let k = 0; k < 3; k++) {
        const a = await p(`/attempts/${id}/answer`, {
          questionId: qs[k].id,
          optionId: pattern[k] ? right(qs[k]) : wrong(qs[k]),
        });
        assert.equal(a.status, 201, JSON.stringify(a.body));
      }
      attempts.push({ id, p, u: users[i] });
    }

    // tugallanmagan urinish — 400
    const early = await jget(
      await fetch(`${BASE}/attempts/${attempts[0].id}/rasch`, { headers: users[0].H }),
    );
    assert.equal(early.status, 400, "tugallanmagan urinishga Rasch berildi");

    for (const a of attempts) assert.equal((await a.p(`/attempts/${a.id}/finish`)).status, 201);

    // auth yo'q — 401
    const noauth = await fetch(`${BASE}/attempts/${attempts[0].id}/rasch`);
    assert.equal(noauth.status, 401);

    // boshqa foydalanuvchining urinishi — 403 (egalik)
    const foreign = await jget(
      await fetch(`${BASE}/attempts/${attempts[0].id}/rasch`, { headers: users[1].H }),
    );
    assert.equal(foreign.status, 403, "BOSHQA foydalanuvchi natijasi o'qildi");

    // mavjud bo'lmagan urinish — 403 (mavjudlik oshkor qilinmaydi)
    const ghost = await jget(
      await fetch(`${BASE}/attempts/does-not-exist/rasch`, { headers: users[0].H }),
    );
    assert.equal(ghost.status, 403);

    const get = async (a) =>
      (await jget(await fetch(`${BASE}/attempts/${a.id}/rasch`, { headers: a.u.H }))).body.data;
    const top = await get(attempts[0]);
    const mid = await get(attempts[2]); // [true,true,false]
    const low = await get(attempts[1]); // [true,false,false]

    for (const r of [top, mid, low]) {
      assert.equal(r.reliable, true, "6 ta javob bilan kalibrlash ishonchli bo'lishi kerak");
      assert.ok(r.explanation.summary.length > 10);
      assert.ok(r.explanation.steps.length >= 3);
      assert.ok(Number.isFinite(r.score) && r.score >= 0 && r.score <= 75);
      assert.equal(typeof r.grade, "string");
    }
    assert.equal(top.score, 75, "hammasi to'g'ri = maksimal ball");
    assert.ok(
      top.score > mid.score && mid.score > low.score,
      `monotonlik: ${top.score} > ${mid.score} > ${low.score}`,
    );
    // sirt (javob kaliti) Rasch javobida oshkor bo'lmasin
    assert.ok(!JSON.stringify(top).includes("optionId"));
  } finally {
    delete process.env.RASCH_MIN_N;
    await api.stop();
  }
});

test("Rasch: kalibrlash ma'lumoti kam bo'lsa halol 'ishonchsiz' + zaxira foiz (fabrikatsiya yo'q)", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 9400, tag: "rasch2" });
  const { BASE, prisma } = api;
  try {
    const tests = await prisma.test.findMany({
      where: { isDeleted: false, kind: { in: ["test", "sinov"] } },
      include: {
        questions: {
          where: { isDeleted: false },
          include: { options: { where: { isDeleted: false } } },
        },
      },
    });
    const tst = tests.find(
      (x) =>
        x.questions.length >= 2 && x.questions.every((q) => q.options.some((o) => o.isCorrect)),
    );
    await prisma.test.update({ where: { id: tst.id }, data: { tier: "free", isActive: true } });
    const u = await login(BASE, { id: 999000399, first_name: "Solo", language_code: "uz" });
    const p = post(BASE, u.H);
    const st = await p("/attempts/start", { testId: tst.id, lang: "uz" });
    const id = st.body.data.attemptId;
    for (const q of tst.questions)
      await p(`/attempts/${id}/answer`, {
        questionId: q.id,
        optionId: q.options.find((o) => o.isCorrect).id,
      });
    await p(`/attempts/${id}/finish`);
    const r = (await jget(await fetch(`${BASE}/attempts/${id}/rasch`, { headers: u.H }))).body.data;
    assert.equal(
      r.reliable,
      false,
      "bitta foydalanuvchi ma'lumotidan 'ishonchli' Rasch o'ylab topildi",
    );
    assert.equal(r.fallbackPercentage, 100);
    assert.ok(
      r.explanation.steps.length >= 3,
      "ma'lumot kam bo'lsa ham tushuntirish bo'sh bo'lmasin",
    );
  } finally {
    await api.stop();
  }
});
