/**
 * Live multi-select E2E — REQ-004 / EVID-038. Haqiqiy Socket.IO + HTTP server + vaqtincha DB.
 * Muammo shakli: "2+ variant tanlash ba'zan qayd etilmaydi". Tekshiriladi: to'plam bitta atomik
 * yuborilganda har doim qayd etiladi, to'liq mos = ball, qisman/ortiqcha = 0, takroriy javob
 * qayta ballanmaydi, bitta variant bilan multi savolni "yutib" bo'lmaydi.
 */
import { test } from "node:test";
import assert from "node:assert";
import { createRequire } from "node:module";
import { join } from "node:path";
import { startApi, login, prerequisitesMissing, sleep, apiDir } from "./_harness.mjs";

// Resolved the way the webapp resolves it. A missing client must fail the test: a hard-coded pnpm folder name
// made it skip silently after a version bump.
const clientRequire = createRequire(join(apiDir, "..", "webapp", "package.json"));

function connect(io, BASE, token) {
  const origin = BASE.replace(/\/api\/v1$/, "");
  const s = io(origin, { auth: { token }, transports: ["websocket"], reconnection: false });
  const events = [];
  s.onAny((name, payload) => events.push({ name, payload }));
  const waitFor = async (name, pred = () => true, ms = 4000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const e = events.find((x) => x.name === name && pred(x.payload));
      if (e) return e.payload;
      await sleep(25);
    }
    throw new Error(`"${name}" kelmadi; kelganlar: ${JSON.stringify(events.map((e) => e.name))}`);
  };
  return { s, events, waitFor };
}

test("Live multi_select: atomik to'plam, to'liq mos = ball, qisman = 0, idempotent", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }
  const { io } = clientRequire("socket.io-client");
  const api = await startApi({ portBase: 9600, tag: "livemulti" });
  const { BASE, prisma } = api;
  let c1;
  try {
    const mk = async (type, nOpts, correctIdx, tag = null) => {
      const test = await prisma.test.findFirst({ where: { isDeleted: false } });
      const q = await prisma.question.create({ data: { testId: test.id, type } });
      const opts = [];
      for (let i = 0; i < nOpts; i++)
        opts.push(
          await prisma.option.create({
            data: {
              ...(tag ? { id: `${tag}-${"abcdefghij"[i]}` } : {}),
              questionId: q.id,
              isCorrect: correctIdx.includes(i),
              order: i,
            },
          }),
        );
      return { q, opts };
    };
    const M1 = await mk("multi_select", 4, [0, 2]);
    const M2 = await mk("multi_select", 4, [1, 3], "m2x" + Date.now()); // id tartibi ma'lum: qisman = to'g'ri to'plamning PREFIKSI
    const M3 = await mk("multi_select", 4, [0, 1]);
    const S1 = await mk("single_choice", 3, [1]);
    const ids = [M1, M2, M3, S1].map((x) => x.q.id);
    const lt = await prisma.liveTest.create({
      data: { questionIds: JSON.stringify(ids), basePoints: 100, tier: "free", isActive: true },
    });

    const u = await login(BASE, { id: 999000600, first_name: "L", language_code: "uz" });
    c1 = connect(io, BASE, u.access);
    await c1.waitFor("connect").catch(() => {}); // ba'zan 'connect' ichki
    c1.s.emit("join_session", { liveTestId: lt.id });
    const joined = await c1.waitFor("joined");
    const sid = joined.sessionId;
    const ans = (q, payload) => {
      const before = c1.events.length;
      c1.s.emit("answer", { sessionId: sid, questionId: q.q.id, ...payload });
      return (async () => {
        const t0 = Date.now();
        while (Date.now() - t0 < 4000) {
          const e = c1.events
            .slice(before)
            .find(
              (x) =>
                (x.name === "answer_result" && x.payload.questionId === q.q.id) ||
                x.name === "live_error",
            );
          if (e) return e;
          await sleep(25);
        }
        throw new Error("javob natijasi kelmadi (qayd etilmadi!)");
      })();
    };

    // M1: to'g'ri to'plam, TARTIB boshqacha — to'liq ball
    const r1 = await ans(M1, { optionIds: [M1.opts[2].id, M1.opts[0].id] });
    assert.equal(r1.name, "answer_result", JSON.stringify(r1));
    assert.equal(r1.payload.isCorrect, true);
    assert.equal(r1.payload.score, 100);

    // M2: qisman (faqat bittasi) — 0 ball, lekin QAYD ETILADI
    const r2 = await ans(M2, { optionIds: [M2.opts[1].id] });
    assert.equal(r2.name, "answer_result");
    assert.equal(r2.payload.isCorrect, false);
    assert.equal(r2.payload.score, 100, "qisman javobga ball berildi");

    // M3: ortiqcha variant bilan — 0
    const r3 = await ans(M3, { optionIds: [M3.opts[0].id, M3.opts[1].id, M3.opts[2].id] });
    assert.equal(r3.payload.isCorrect, false);
    assert.equal(r3.payload.score, 100, "ortiqcha tanlovga ball berildi");

    // S1: single_choice — 2 variant yuborish rad etiladi; keyin bitta to'g'ri qabul
    const bad = await ans(S1, { optionIds: [S1.opts[0].id, S1.opts[1].id] });
    assert.equal(bad.name, "live_error", "single_choice'ga 2 variant qabul qilindi");
    const r4 = await ans(S1, { optionId: S1.opts[1].id }); // eski formati ham ishlaydi
    assert.equal(r4.payload.isCorrect, true);
    assert.equal(r4.payload.score, 200);

    // DB: javoblar to'liq qayd etilgan (3 multi + 1 single = 4), M1 ikki id bilan
    const rows = await prisma.liveAnswer.findMany({ where: { sessionId: sid } });
    assert.equal(rows.length, 4, `qayd etilgan javoblar: ${rows.length}`);
    const m1row = rows.find((r) => r.questionId === M1.q.id);
    assert.equal(m1row.optionId.split(",").length, 2, "ikkala tanlov saqlanmadi");

    // Idempotent: M1'ni boshqa to'plam bilan qayta yuborish ballni o'zgartirmaydi
    const dup = await ans(M1, { optionIds: [M1.opts[1].id] });
    assert.equal(dup.payload.duplicate, true);
    // (gateway FIX-6 keshi eski natijani qaytaradi — haqiqat DB'da)
    const part = await prisma.liveParticipant.findFirst({ where: { sessionId: sid } });
    assert.equal(part.score, 200, "takroriy javob ballni o'zgartirdi");
    assert.equal(await prisma.liveAnswer.count({ where: { sessionId: sid } }), 4);
  } finally {
    c1?.s.disconnect();
    await api.stop();
  }
});
