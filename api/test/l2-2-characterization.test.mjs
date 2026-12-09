/**
 * L2-2 characterization (rasch, certificates): written on the old code, must pass unchanged after the L3 move.
 * E2E through the real server. Responses are checked by their complete key set.
 * Envelope: { status_code, data, message }; `d(r)` returns the data part.
 * Rasch route stays in the tests controller (GET /attempts/:id/rasch); certificates route is /certificates.
 */
import { test } from "vitest";
import assert from "node:assert";
import { startApi, login, jget, prerequisitesMissing } from "./_harness.mjs";

const keys = (o) => Object.keys(o).sort();
const d = (r) => r.body.data;
const send = (BASE, H) => (method, path, body) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { ...H, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(jget);

async function userOf(prisma, telegramId) {
  return prisma.user.findUnique({ where: { telegramId: String(telegramId) } });
}

async function seedAttempt(
  prisma,
  userId,
  testId,
  { status = "completed", kind = "test", percentage = 80, answers = [] } = {},
) {
  const a = await prisma.attempt.create({
    data: {
      userId,
      testId,
      kind,
      status,
      percentage,
      score: percentage,
      finishedAt: status === "completed" ? new Date() : null,
    },
  });
  for (const x of answers) {
    await prisma.answerLog.create({
      data: {
        attemptId: a.id,
        questionId: x.questionId,
        optionId: x.optionId,
        isCorrect: x.isCorrect,
      },
    });
  }
  return a;
}

// ───────────────────────── rasch ─────────────────────────
test("L2-2 characterization: rasch", async (t) => {
  if (prerequisitesMissing()) return t.skip();
  const api = await startApi({ portBase: 10350, tag: "l22ra" });
  const { BASE, prisma } = api;
  try {
    const UID = 999350001;
    const VID = 999350002;
    const U = send(BASE, (await login(BASE, { id: UID, first_name: "U", language_code: "uz" })).H);
    const V = send(BASE, (await login(BASE, { id: VID, first_name: "V", language_code: "uz" })).H);
    const u = await userOf(prisma, UID);
    const test0 = await prisma.test.findFirst({
      where: { isDeleted: false, isActive: true },
      include: {
        questions: {
          where: { isDeleted: false },
          include: { options: { where: { isDeleted: false } } },
        },
      },
    });
    const qs = test0.questions.filter((q) => q.options.length >= 2).slice(0, 4);
    const correctOf = (q) => q.options.find((o) => o.isCorrect);
    const wrongOf = (q) => q.options.find((o) => !o.isCorrect);

    assert.equal((await fetch(`${BASE}/attempts/nope/rasch`)).status, 401, "RA-1 auth required");

    const inprog = await seedAttempt(prisma, u.id, test0.id, {
      status: "in_progress",
      percentage: 0,
    });
    assert.equal(
      (await U("GET", `/attempts/${inprog.id}/rasch`)).status,
      400,
      "RA-3 not completed",
    );
    assert.equal((await U("GET", "/attempts/nope/rasch")).status, 403, "RA-2 unknown attempt");

    const answers = [
      { questionId: qs[0].id, optionId: correctOf(qs[0]).id, isCorrect: true },
      { questionId: qs[1].id, optionId: correctOf(qs[1]).id, isCorrect: true },
      { questionId: qs[2].id, optionId: wrongOf(qs[2]).id, isCorrect: false },
      { questionId: qs[3].id, optionId: wrongOf(qs[3]).id, isCorrect: false },
    ];
    const done = await seedAttempt(prisma, u.id, test0.id, { answers });
    const r = await U("GET", `/attempts/${done.id}/rasch`);
    assert.equal(r.status, 200, "RA-4 ok");
    const body = d(r);
    assert.deepEqual(
      keys(body),
      [
        "answered",
        "attemptId",
        "calibratedItems",
        "explanation",
        "fallbackPercentage",
        "grade",
        "maxScore",
        "rawCorrect",
        "reliable",
        "score",
        "se",
        "theta",
        "totalItems",
      ],
      "RA-4 key set",
    );
    assert.deepEqual(
      keys(body.explanation),
      ["easyMissed", "hardSolved", "nextGrade", "pointsToNextGrade", "steps", "summary"],
      "RA-4 explanation key set",
    );
    assert.equal(body.totalItems, 4);
    assert.equal(body.fallbackPercentage, 50, "RA-4 fallback = correct/total rounded");
    assert.equal(body.attemptId, done.id);
    assert.equal(body.reliable, false, "RA-7 too few calibrated items");

    assert.equal((await V("GET", `/attempts/${done.id}/rasch`)).status, 403, "RA-2 other user");

    const empty = await seedAttempt(prisma, u.id, test0.id, { answers: [] });
    const e = d(await U("GET", `/attempts/${empty.id}/rasch`));
    assert.deepEqual(
      [e.totalItems, e.fallbackPercentage, e.reliable],
      [0, 0, false],
      "RA-5 empty attempt",
    );
  } finally {
    await api.stop();
  }
});

// ───────────────────────── certificates ─────────────────────────
test("L2-2 characterization: certificates", async (t) => {
  if (prerequisitesMissing()) return t.skip();
  const api = await startApi({ portBase: 10340, tag: "l22ce" });
  const { BASE, prisma } = api;
  try {
    const UID = 999340001;
    const VID = 999340002;
    const ulog = await login(BASE, { id: UID, first_name: "U", language_code: "uz" });
    const U = send(BASE, ulog.H);
    const V = send(BASE, (await login(BASE, { id: VID, first_name: "V", language_code: "uz" })).H);
    const u = await userOf(prisma, UID);
    const test0 = await prisma.test.findFirst({ where: { isDeleted: false, isActive: true } });
    const tt = await prisma.testTranslation.findFirst({ where: { testId: test0.id, lang: "uz" } });
    const passTitle = tt ? `${tt.title} — sertifikat` : "Oliy Matematika TV sertifikati";

    assert.equal(
      (await fetch(`${BASE}/certificates`, { method: "POST" })).status,
      401,
      "CE-1 issue needs auth",
    );
    assert.equal((await fetch(`${BASE}/certificates/mine`)).status, 401, "CE-10");

    const pass = await seedAttempt(prisma, u.id, test0.id, { percentage: 80 });
    const c1 = await U("POST", "/certificates", { attemptId: pass.id });
    assert.equal(c1.status, 201, "CE-2 issue passing attempt");
    const CERT_KEYS = [
      "attemptId",
      "code",
      "hasPdf",
      "holder",
      "id",
      "issuedAt",
      "pdfUrl",
      "qrDataUrl",
      "score",
      "title",
      "verifyPath",
    ];
    assert.deepEqual(keys(d(c1)), CERT_KEYS, "CE-2 certificate key set");
    assert.equal(d(c1).title, passTitle, "CE-2 title from the test");
    assert.equal(d(c1).score, 80);
    assert.equal(d(c1).hasPdf, true);
    assert.equal(d(c1).pdfUrl, `/api/v1/certificates/${d(c1).id}/pdf`);

    const c1again = await U("POST", "/certificates", { attemptId: pass.id });
    assert.equal(d(c1again).id, d(c1).id, "CE-3 same attempt returns the same certificate");

    assert.equal(
      (await V("POST", "/certificates", { attemptId: pass.id })).status,
      403,
      "CE-4 other user's attempt",
    );
    const open = await seedAttempt(prisma, u.id, test0.id, {
      status: "in_progress",
      percentage: 0,
    });
    const o = await U("POST", "/certificates", { attemptId: open.id });
    assert.equal(o.status, 400, "CE-5");
    assert.equal(o.body.message, "Urinish yakunlanmagan");
    const practice = await seedAttempt(prisma, u.id, test0.id, {
      kind: "practice",
      percentage: 100,
    });
    const p = await U("POST", "/certificates", { attemptId: practice.id });
    assert.equal(p.status, 400, "CE-6 practice attempt");
    assert.equal(p.body.message, "Sertifikat faqat haqiqiy test urinishi uchun beriladi");
    const low = await seedAttempt(prisma, u.id, test0.id, { percentage: 40 });
    const l = await U("POST", "/certificates", { attemptId: low.id });
    assert.equal(l.status, 400, "CE-7 below pass");
    assert.equal(l.body.message, "Sertifikat uchun kamida 60% talab qilinadi");

    const plain = await U("POST", "/certificates", {});
    assert.equal(plain.status, 201, "CE-8");
    assert.equal(d(plain).title, "Oliy Matematika TV sertifikati");
    assert.equal(d(plain).score, null);

    const mine = d(await U("GET", "/certificates/mine"));
    assert.equal(mine.length, 2, "CE-9 own certificates only");
    assert.deepEqual(keys(mine[0]), CERT_KEYS, "CE-9 mine key set");
    assert.equal(d(await V("GET", "/certificates/mine")).length, 0, "CE-9 other user sees none");

    const pdf = await fetch(`${BASE}/certificates/${d(c1).id}/pdf`, { headers: ulog.H });
    assert.equal(pdf.status, 200, "CE-11");
    assert.equal(pdf.headers.get("content-type"), "application/pdf");
    assert.equal(pdf.headers.get("content-disposition"), `inline; filename="${d(c1).code}.pdf"`);
    assert.equal(
      (await fetch(`${BASE}/certificates/${d(c1).id}/pdf`)).status,
      401,
      "CE-11 pdf needs auth",
    );
    assert.equal((await V("GET", `/certificates/${d(c1).id}/pdf`)).status, 403, "CE-12");

    const noKey = await prisma.certificate.create({
      data: { userId: u.id, code: "MP-NOKEY001", title: "x", storageKey: null },
    });
    assert.equal((await U("GET", `/certificates/${noKey.id}/pdf`)).status, 404, "CE-13 no PDF");

    const ver = d(await fetch(`${BASE}/certificates/${d(c1).code}/verify`).then(jget));
    assert.deepEqual(
      keys(ver),
      ["code", "holder", "issuedAt", "qrDataUrl", "score", "title", "valid"],
      "CE-14 verify key set",
    );
    assert.equal(ver.valid, true);
    assert.equal(ver.score, 80);
    assert.deepEqual(
      d(await fetch(`${BASE}/certificates/abc/verify`).then(jget)),
      { valid: false, code: "abc" },
      "CE-15",
    );
    const unknown = d(await fetch(`${BASE}/certificates/MP-ZZZZZZZZ/verify`).then(jget));
    assert.equal(unknown.valid, false, "CE-16");

    const qr = await fetch(`${BASE}/certificates/${d(c1).code}/qr.png`);
    assert.equal(qr.status, 200, "CE-17");
    assert.equal(qr.headers.get("content-type"), "image/png");
    assert.equal((await fetch(`${BASE}/certificates/MP-ZZZZZZZZ/qr.png`)).status, 404, "CE-18");
  } finally {
    await api.stop();
  }
});
