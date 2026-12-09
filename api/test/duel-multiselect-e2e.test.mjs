/** Duel multi_select E2E (REST) — REQ-004: live bilan bir xil qoida; qisman = 0; takror = qayta ballanmaydi. */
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

test("Duel: multi_select aniq moslik, yaroqsiz kirish rad, idempotent", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const api = await startApi({ portBase: 9900, tag: "duelmulti" });
  const { BASE, prisma } = api;
  try {
    const tst = await prisma.test.findFirst({ where: { isDeleted: false } });
    const tag = "dm" + Date.now();
    const mk = async (type, n, correct, qtag) => {
      const q = await prisma.question.create({ data: { testId: tst.id, type } });
      const opts = [];
      for (let i = 0; i < n; i++)
        opts.push(
          await prisma.option.create({
            data: {
              id: `${qtag}-${"abcd"[i]}`,
              questionId: q.id,
              isCorrect: correct.includes(i),
              order: i,
            },
          }),
        );
      return { q, opts };
    };
    const M = await mk("multi_select", 4, [1, 3], tag + "m"); // to'g'ri: b,d; qisman 'b' = to'g'ri to'plam prefiksi
    const M2 = await mk("multi_select", 4, [0, 2], tag + "n");
    const S = await mk("single_choice", 3, [1], tag + "s");
    const lt = await prisma.liveTest.create({
      data: {
        questionIds: JSON.stringify([M.q.id, M2.q.id, S.q.id]),
        tier: "free",
        isActive: true,
      },
    });

    const U = send(
      BASE,
      (await login(BASE, { id: 999000900, first_name: "D", language_code: "uz" })).H,
    );
    const started = await U("POST", "/duels", { liveTestId: lt.id });
    assert.equal(started.status, 201, JSON.stringify(started.body));
    const duelId = data(started).duelId;
    const ans = (q, body) => U("POST", `/duels/${duelId}/answer`, { questionId: q.q.id, ...body });

    const partial = await ans(M, { optionIds: [M.opts[1].id] });
    assert.equal(partial.status, 201, JSON.stringify(partial.body));
    assert.equal(data(partial).isCorrect, false, "qisman tanlov to'g'ri hisoblandi");
    assert.equal(data(partial).score, 0);

    const full = await ans(M2, { optionIds: [M2.opts[2].id, M2.opts[0].id] });
    assert.equal(data(full).isCorrect, true);
    assert.equal(data(full).score, 100 * 1 || data(full).score); // base ball serverdan; > 0 shart
    assert.ok(data(full).score > 0);
    const scoreAfter = data(full).score;

    assert.equal(
      (await ans(S, { optionIds: [S.opts[0].id, S.opts[1].id] })).status,
      400,
      "single'ga 2 variant o'tdi",
    );
    assert.equal((await ans(S, { optionIds: [] })).status, 400);
    assert.equal((await ans(S, { optionIds: ["yoq"] })).status, 400);
    assert.equal(
      (await ans(S, { optionId: S.opts[1].id })).status,
      201,
      "eski bitta-variant formati",
    );

    const dup = await ans(M2, { optionIds: [M2.opts[1].id] });
    assert.equal(data(dup).duplicate, true);
    const d = await prisma.duel.findUnique({ where: { id: duelId } });
    assert.ok(d.score1 > scoreAfter, "single to'g'ri javob ball qo'shmadi");
    assert.equal(await prisma.duelAnswer.count({ where: { duelId } }), 3);
  } finally {
    await api.stop();
  }
});
