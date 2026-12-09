/**
 * L2-5 characterization (tests + practice): written on the old code, must pass unchanged after the L3 move.
 * E2E through the real server; responses are checked by their complete key set.
 * The test used here is seeded through Prisma (two questions, two options each, one correct).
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

async function seedTest(
  prisma,
  { tier = "free", isDemo = true, isActive = true, title = "Test A" } = {},
) {
  const mkQ = (order, content, correctFirst) => ({
    type: "single_choice",
    points: 1,
    order,
    translations: { create: [{ lang: "uz", content, explanation: `Izoh ${order}` }] },
    options: {
      create: [
        {
          order: 1,
          isCorrect: correctFirst,
          translations: { create: [{ lang: "uz", text: "A" }] },
        },
        {
          order: 2,
          isCorrect: !correctFirst,
          translations: { create: [{ lang: "uz", text: "B" }] },
        },
      ],
    },
  });
  return prisma.test.create({
    data: {
      tier,
      isDemo,
      isActive,
      timeLimit: 0,
      kind: "test",
      passScore: 60,
      translations: { create: [{ lang: "uz", title, description: "Tavsif" }] },
      questions: { create: [mkQ(1, "Savol 1", true), mkQ(2, "Savol 2", true)] },
    },
    include: {
      questions: { orderBy: { order: "asc" }, include: { options: { orderBy: { order: "asc" } } } },
    },
  });
}

test("L2-5 characterization: tests and practice", async (t) => {
  if (prerequisitesMissing()) return t.skip();
  const api = await startApi({ portBase: 10380, tag: "l25tst" });
  const { BASE, prisma } = api;
  try {
    const ulog = await login(BASE, { id: 999380001, first_name: "U", language_code: "uz" });
    const U = send(BASE, ulog.H);
    const V = send(
      BASE,
      (await login(BASE, { id: 999380002, first_name: "V", language_code: "uz" })).H,
    );
    const P = send(
      BASE,
      (await login(BASE, { id: 999380003, first_name: "P", language_code: "uz" })).H,
    );
    await prisma.user.updateMany({ where: { telegramId: "999380003" }, data: { isPremium: true } });
    const uid = (await prisma.user.findUnique({ where: { telegramId: "999380001" } })).id;

    const t1 = await seedTest(prisma, { title: "Test A" });
    const q1 = t1.questions[0];
    const q2 = t1.questions[1];
    const paid = await seedTest(prisma, { tier: "standart", isDemo: false, title: "Premium test" });
    const hidden = await seedTest(prisma, { isActive: false, title: "Yashirin" });
    const coll = await prisma.testCollection.create({
      data: {
        order: 1,
        translations: { create: [{ lang: "uz", title: "To'plam", description: "T" }] },
        items: { create: [{ testId: t1.id, order: 1 }] },
      },
    });

    assert.equal((await fetch(`${BASE}/tests`)).status, 401, "TS-1 auth required");

    const list = d(await U("GET", "/tests"));
    const item = list.find((x) => x.id === t1.id);
    assert.deepEqual(
      keys(item),
      ["id", "isDemo", "kind", "moduleId", "questionCount", "tier", "timeLimit", "title"],
      "TS-2 list key set",
    );
    assert.equal(item.questionCount, 2);
    assert.equal(
      list.some((x) => x.id === hidden.id),
      false,
      "TS-2 inactive hidden",
    );

    const cols = d(await U("GET", "/test-collections"));
    const crow = cols.find((c) => c.id === coll.id);
    assert.deepEqual(
      keys(crow),
      ["description", "id", "testCount", "title"],
      "TS-3 collections key set",
    );
    const cdet = d(await U("GET", `/test-collections/${coll.id}`));
    assert.deepEqual(
      keys(cdet),
      ["description", "id", "tests", "title"],
      "TS-3 collection detail key set",
    );
    assert.deepEqual(
      keys(cdet.tests[0]),
      ["id", "isDemo", "kind", "questionCount", "tier", "timeLimit", "title"],
      "TS-3 collection test key set",
    );
    assert.equal((await U("GET", "/test-collections/nope")).status, 404, "TS-3 unknown collection");

    const det = d(await U("GET", `/tests/${t1.id}`));
    assert.deepEqual(keys(det), ["id", "questions", "timeLimit", "title"], "TS-4 detail key set");
    assert.deepEqual(
      keys(det.questions[0]),
      ["content", "id", "options", "order", "points", "type"],
      "TS-4 question key set",
    );
    assert.deepEqual(
      keys(det.questions[0].options[0]),
      ["id", "order", "text"],
      "TS-4 options carry no isCorrect",
    );

    assert.equal(
      (await U("GET", `/tests/${hidden.id}`)).status,
      404,
      "TS-5 inactive test for a user",
    );
    assert.equal((await U("GET", `/tests/${paid.id}`)).status, 403, "TS-5 premium test for a user");
    assert.equal((await P("GET", `/tests/${paid.id}`)).status, 200, "TS-5 premium user");

    // TS-6 start, TS-7 resume
    const st = await U("POST", "/attempts/start", { testId: t1.id });
    assert.equal(st.status, 201, "TS-6 start");
    assert.deepEqual(
      keys(d(st)),
      [
        "answers",
        "attemptId",
        "deadlineAt",
        "id",
        "kind",
        "questions",
        "resumed",
        "revealAnswers",
        "serverNow",
        "startedAt",
        "timeLimit",
        "title",
      ],
      "TS-6 start key set",
    );
    assert.equal(d(st).resumed, false);
    const attemptId = d(st).attemptId;
    const again = d(await U("POST", "/attempts/start", { testId: t1.id }));
    assert.equal(again.attemptId, attemptId, "TS-7 resumes the open attempt");
    assert.equal(again.resumed, true);
    const active = d(await U("GET", "/attempts/active"));
    assert.equal(active.attemptId, attemptId, "TS-8 active attempt");
    assert.equal(
      (
        await V("POST", `/attempts/${attemptId}/answer`, {
          questionId: q1.id,
          optionId: q1.options[0].id,
        })
      ).status,
      403,
      "TS-9 other user",
    );

    // TS-9 answer
    const correct = d(
      await U("POST", `/attempts/${attemptId}/answer`, {
        questionId: q1.id,
        optionId: q1.options[0].id,
      }),
    );
    assert.deepEqual(keys(correct), ["explanation", "isCorrect"], "TS-9 answer key set");
    assert.equal(correct.isCorrect, true);
    assert.equal(correct.explanation, null, "TS-9 no explanation in an exam");
    const same = d(
      await U("POST", `/attempts/${attemptId}/answer`, {
        questionId: q1.id,
        optionId: q1.options[0].id,
      }),
    );
    assert.equal(same.isCorrect, true, "TS-9 same answer again is idempotent");
    const other = await U("POST", `/attempts/${attemptId}/answer`, {
      questionId: q1.id,
      optionId: q1.options[1].id,
    });
    assert.equal(other.status, 400, "TS-9 a different answer is refused in a graded attempt");
    assert.equal(other.body.message, "Bu savolga allaqachon javob berilgan");
    assert.equal(
      (
        await U("POST", `/attempts/${attemptId}/answer`, {
          questionId: q1.id,
          optionId: q2.options[0].id,
        })
      ).status,
      400,
      "TS-9 option of another question",
    );
    const wrong = d(
      await U("POST", `/attempts/${attemptId}/answer`, {
        questionId: q2.id,
        optionId: q2.options[1].id,
      }),
    );
    assert.equal(wrong.isCorrect, false, "TS-9 wrong answer");

    // TS-10 finish, TS-11 result
    const fin = await U("POST", `/attempts/${attemptId}/finish`);
    assert.equal(fin.status, 201, "TS-10 finish");
    assert.deepEqual(
      keys(d(fin)),
      [
        "attemptId",
        "certEligible",
        "certThreshold",
        "kind",
        "passThreshold",
        "passed",
        "percentage",
        "previousPercentage",
        "score",
        "skipped",
        "status",
        "testId",
        "total",
      ],
      "TS-10 finish key set",
    );
    assert.deepEqual(
      [d(fin).score, d(fin).total, d(fin).percentage, d(fin).passed],
      [1, 2, 50, false],
      "TS-10 values",
    );
    const fin2 = d(await U("POST", `/attempts/${attemptId}/finish`));
    assert.equal(fin2.percentage, 50, "TS-10 finish twice keeps the result");
    const res = d(await U("GET", `/attempts/${attemptId}/result`));
    assert.deepEqual(
      keys(res),
      ["attemptId", "finishedAt", "percentage", "score", "startedAt", "status"],
      "TS-11 result key set",
    );
    assert.equal(res.status, "completed");
    assert.equal((await V("GET", `/attempts/${attemptId}/result`)).status, 403, "TS-11 other user");

    // TS-12 review
    const rev = d(await U("GET", `/attempts/${attemptId}/review?lang=uz`));
    assert.deepEqual(
      keys(rev),
      ["attemptId", "byTopic", "kind", "questions", "summary", "testId", "testTitle"],
      "TS-12 review key set",
    );
    assert.deepEqual(
      keys(rev.summary),
      ["passThreshold", "passed", "percentage", "score", "skipped", "total"],
      "TS-12 summary key set",
    );
    assert.deepEqual(
      keys(rev.questions[0]),
      [
        "content",
        "correctOptionId",
        "correctText",
        "explanation",
        "isCorrect",
        "order",
        "points",
        "questionId",
        "skipped",
        "topicId",
        "topicName",
        "yourOptionId",
        "yourText",
      ],
      "TS-12 question key set",
    );
    assert.equal(rev.questions[0].explanation, "Izoh 1", "TS-12 explanation after the attempt");

    // TS-13 mine
    const mine = d(await U("GET", "/attempts"));
    assert.deepEqual(
      keys(mine[0]),
      [
        "attemptId",
        "finishedAt",
        "kind",
        "percentage",
        "score",
        "startedAt",
        "status",
        "testTitle",
        "total",
      ],
      "TS-13 mine key set",
    );
    assert.equal(mine[0].total, 2);

    // TS-15 practice: summary and the wrong answer goes to the mistakes bank
    const sum = d(await U("GET", "/practice/summary"));
    assert.deepEqual(
      keys(sum),
      ["due", "leeches", "mistakes", "nextDueAt"],
      "TS-15 summary key set",
    );
    assert.equal(sum.mistakes, 1, "TS-15 one wrong question");
    const mis = d(await U("GET", "/practice/mistakes?lang=uz"));
    assert.deepEqual(
      keys(mis),
      ["items", "premiumLimited", "shown", "total"],
      "TS-15 mistakes key set",
    );
    assert.deepEqual(
      keys(mis.items[0]),
      ["content", "questionId", "topicName"],
      "TS-15 mistake item key set",
    );
    const ms = await U("POST", "/practice/mistakes/start?lang=uz");
    assert.equal(ms.status, 201, "TS-16 mistakes session");
    assert.equal(d(ms).kind, "mistakes");
    assert.equal(d(ms).questions.length, 1);
    const rv = await U("POST", "/practice/review/start?lang=uz");
    assert.equal(rv.status, 201, "TS-16 wrong answer is queued for review");
    assert.equal(d(rv).kind, "review");
    assert.equal(d(rv).questions.length, 1, "TS-16 the wrong question only");
    void uid;
  } finally {
    await api.stop();
  }
});
