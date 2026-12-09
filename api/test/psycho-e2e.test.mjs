/**
 * [psycho] Arxetip profil E2E — doimiy qorovul (real HTTP + DB). Invariantlar:
 *
 *   F1 — SERVER-ADOLAT: vaziyat tanlovlari `statEffects`/`effects`ni submitdan OLDIN
 *        YUBORMAYDI (trait effektlari server-only). Buzilsa → tanlovda effekt paydo bo'ladi.
 *   A1 — ARXETIP: hamma vaziyatда bir xil trait ("strateg") tanlansa → arxetip = "strateg"
 *        (computeArchetype argmax). Ball/daraja YO'Q — mode="psycho".
 *   N1 — STATGA SIZMASLIK: psycho urinish tugagach `simulatorsCompleted` va `streak`
 *        O'ZGARMAYDI (user.service `mode:"sim"` filtri). Bu ENG kritik integritet.
 *
 * MUTATSIYA-TASDIQ: user.service.ts'dagi `simulator: { mode: "sim" }` filtrini olib
 * tashlansa N1 yiqiladi (simulatorsCompleted=1 bo'lib qoladi). Server-adolat buzilsa F1 yiqiladi.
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
const GET = (BASE, H) => (path) => fetch(`${BASE}${path}`, { headers: H }).then(jget);

test("psycho: server-adolat, arxetip argmax, statga sizmaslik", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }

  const api = await startApi({ portBase: 9400, tag: "psycho" });
  const { BASE, prisma } = api;

  try {
    const u = await login(BASE, { id: 999000701, first_name: "Psy", language_code: "uz" });
    const post = POST(BASE, u.H);
    const get = GET(BASE, u.H);

    // Faol psycho simulyator (seed'dан) — bo'lmasa test predmeti yo'q.
    const sim = await prisma.simulator.findFirst({
      where: { mode: "psycho", isDeleted: false, isActive: true },
    });
    if (!sim) {
      t.skip("psycho simulyator seed'da yo'q");
      return;
    }

    // Har vaziyat uchun "strateg"ni eng ko'p oshiruvchi choice'ni DB'dan aniqlaymiz
    // (klient buni BILMAYDI — server-only; test prisma orqali biladi).
    const situations = await prisma.situation.findMany({
      where: { simulatorId: sim.id, isDeleted: false },
      orderBy: { order: "asc" },
      include: { choices: { where: { isDeleted: false } } },
    });
    const strategChoiceBySituation = {};
    for (const s of situations) {
      let best = null;
      let bestVal = -Infinity;
      for (const c of s.choices) {
        const eff = JSON.parse(c.statEffects || "{}");
        const v = typeof eff.strateg === "number" ? eff.strateg : -Infinity;
        if (v > bestVal) {
          bestVal = v;
          best = c.id;
        }
      }
      strategChoiceBySituation[s.id] = best;
    }

    // ─── Boshlash ───
    const start = await post("/simulator-attempts/start", { simulatorId: sim.id, lang: "uz" });
    assert.equal(start.status, 201, `start: ${JSON.stringify(start.body)}`);
    const attemptId = start.body.data.attemptId;
    let situation = start.body.data.situation;
    assert.ok(situation, "birinchi vaziyat bor");

    // ─── F1: SERVER-ADOLAT — tanlovlarda effekt YO'Q ───
    for (const c of situation.choices) {
      assert.ok(!("statEffects" in c), "F1: statEffects submitdan oldin sizmasin");
      assert.ok(!("effects" in c), "F1: effects submitdan oldin sizmasin");
    }

    // ─── I18N-1: statDefs LOKALIZATSIYALANGAN (label STRING) ───
    // Regressiya qorovuli: startAttempt xom `label` i18n obyektini ({uz,ru,en,kk}) qaytarsa,
    // React uni render qilolmaydi → error #31 → OQ EKRAN (2026-07-12 jonli bug).
    for (const d of start.body.data.statDefs ?? []) {
      assert.equal(
        typeof d.label,
        "string",
        `I18N-1: statDefs.label STRING bo'lishi SHART (i18n obyekt emas) — oldi: ${JSON.stringify(d.label)}`,
      );
    }

    // ─── O'yin: har vaziyatда "strateg"ni tanlaymiz ───
    let guard = 0;
    while (situation && guard++ < 50) {
      const choiceId = strategChoiceBySituation[situation.id] ?? situation.choices[0].id;
      const res = await post(`/simulator-attempts/${attemptId}/choice`, {
        situationId: situation.id,
        choiceId,
        lang: "uz",
      });
      assert.equal(res.status, 201, `choice: ${JSON.stringify(res.body)}`);
      // F1 (yana): keyingi vaziyat tanlovlarida ham effekt yo'q
      if (res.body.data.situation) {
        for (const c of res.body.data.situation.choices) {
          assert.ok(!("statEffects" in c) && !("effects" in c), "F1: effekt sizmasin (keyingi)");
        }
      }
      situation = res.body.data.done ? null : res.body.data.situation;
    }

    // ─── A1: ARXETIP = strateg, ball/daraja yo'q ───
    const fin = await post(`/simulator-attempts/${attemptId}/finish?lang=uz`);
    assert.equal(fin.status, 201, `finish: ${JSON.stringify(fin.body)}`);
    const d = fin.body.data;
    assert.equal(d.mode, "psycho", "A1: mode=psycho");
    assert.ok(d.archetype, "A1: arxetip bor");
    assert.equal(
      d.archetype.key,
      "strateg",
      `A1: dominant strateg → arxetip strateg (oldi: ${d.archetype?.key})`,
    );
    assert.ok(d.archetype.name && d.archetype.emoji, "A1: arxetip nom+emoji lokalizatsiyalangan");
    assert.ok(d.traits && typeof d.traits.strateg === "number", "A1: traits qaytadi");
    assert.ok(!("passed" in d) && !("score" in d), "A1: pass/score semantikasi YO'Q (ballsiz)");

    // DB: arxetip kaliti `rank`da, score=0
    const row = await prisma.simulatorAttempt.findUnique({ where: { id: attemptId } });
    assert.equal(row.status, "completed");
    assert.equal(row.rank, "strateg", "DB: rank=arxetip kaliti");
    assert.equal(row.score, 0, "DB: psycho score=0");

    // ─── N1: STATGA/STREAKGA SIZMASLIK (eng kritik) ───
    const stats = await get("/user/stats");
    assert.equal(stats.status, 200, `stats: ${JSON.stringify(stats.body)}`);
    assert.equal(
      stats.body.data.simulatorsCompleted,
      0,
      `N1: psycho simulatorsCompleted'ga KIRMASIN (oldi: ${stats.body.data.simulatorsCompleted})`,
    );
    assert.equal(
      stats.body.data.streak,
      0,
      `N1: psycho streakka KIRMASIN — faqat psycho qilgan user streak=0 (oldi: ${stats.body.data.streak})`,
    );
  } finally {
    await api.stop();
  }
});
