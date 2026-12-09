/**
 * L2-3 characterization (simulator): written on the old code, must pass unchanged after the L3 move.
 * E2E through the real server; responses are checked by their complete key set.
 * Simulators are seeded through Prisma inside the test database; the envelope is { status_code, data, message }.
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

const STATS = JSON.stringify([
  { key: "bilim", label: "Bilim", color: "#2AABEE", initial: 50 },
  { key: "stress", label: "Stress", color: "#f97316", initial: 20 },
]);
const RANKS = JSON.stringify([
  { min: 0, name: "Boshlovchi", emoji: "🌱", desc: "Boshlang'ich" },
  { min: 100, name: "Tajribali", emoji: "⭐", desc: "Yaxshi" },
]);
const ARCHETYPES = JSON.stringify([
  {
    key: "analitik",
    name: "Analitik",
    emoji: "🧠",
    desc: "Tahlil",
    strengths: "Aniqlik",
    growth: "Tezlik",
  },
]);

async function seedSimulator(prisma, { mode = "sim", tier = "free", isDemo = true, name = "Sim" }) {
  return prisma.simulator.create({
    data: {
      tier,
      isDemo,
      mode,
      passPercent: 60,
      color: "#2AABEE",
      stats: STATS,
      ranks: RANKS,
      archetypes: ARCHETYPES,
      order: 1,
      translations: { create: [{ lang: "uz", name, introText: "Kirish", description: "Tavsif" }] },
      situations: {
        create: [
          {
            order: 1,
            translations: { create: [{ lang: "uz", content: "Birinchi vaziyat" }] },
            choices: {
              create: [
                {
                  order: 1,
                  statEffects: JSON.stringify({ bilim: 30 }),
                  translations: { create: [{ lang: "uz", text: "A" }] },
                },
                {
                  order: 2,
                  statEffects: JSON.stringify({ stress: -10 }),
                  translations: { create: [{ lang: "uz", text: "B" }] },
                },
              ],
            },
          },
          {
            order: 2,
            translations: { create: [{ lang: "uz", content: "Ikkinchi vaziyat" }] },
            choices: {
              create: [
                {
                  order: 1,
                  statEffects: JSON.stringify({ bilim: 5 }),
                  translations: { create: [{ lang: "uz", text: "C" }] },
                },
              ],
            },
          },
        ],
      },
    },
    include: {
      situations: {
        orderBy: { order: "asc" },
        include: { choices: { orderBy: { order: "asc" } } },
      },
    },
  });
}

test("L2-3 characterization: simulator", async (t) => {
  if (prerequisitesMissing()) return t.skip();
  const api = await startApi({ portBase: 10360, tag: "l23sim" });
  const { BASE, prisma } = api;
  try {
    const ulog = await login(BASE, { id: 999360001, first_name: "U", language_code: "uz" });
    const U = send(BASE, ulog.H);
    const V = send(
      BASE,
      (await login(BASE, { id: 999360002, first_name: "V", language_code: "uz" })).H,
    );
    const P = send(
      BASE,
      (await login(BASE, { id: 999360003, first_name: "P", language_code: "uz" })).H,
    );
    await prisma.user.updateMany({ where: { telegramId: "999360003" }, data: { isPremium: true } });
    const uid = (await prisma.user.findUnique({ where: { telegramId: "999360001" } })).id;

    const free = await seedSimulator(prisma, { name: "Bepul" });
    const premium = await seedSimulator(prisma, {
      tier: "standart",
      isDemo: false,
      name: "Premium",
    });
    const psycho = await seedSimulator(prisma, { mode: "psycho", name: "Arxetip" });

    assert.equal((await fetch(`${BASE}/simulators`)).status, 401, "SIM-1 auth required");

    const list = d(await U("GET", "/simulators"));
    const item = list.find((s) => s.id === free.id);
    assert.deepEqual(
      keys(item),
      [
        "archetypesCount",
        "color",
        "description",
        "id",
        "isDemo",
        "mode",
        "name",
        "passPercent",
        "ranks",
        "ranksCount",
        "situationCount",
        "stats",
        "tier",
      ],
      "SIM-2 list key set",
    );
    assert.equal(item.situationCount, 2);
    assert.equal(item.stats[0].label, "Bilim", "SIM-2 stats labels localised");
    assert.equal(
      list.some((s) => s.id === psycho.id),
      false,
      "SIM-2 mode defaults to sim",
    );
    assert.equal(
      d(await U("GET", "/simulators?mode=psycho")).some((s) => s.id === psycho.id),
      true,
      "SIM-2 mode filter",
    );

    const det = d(await U("GET", `/simulators/${free.id}`));
    assert.deepEqual(
      keys(det),
      [
        "archetypes",
        "color",
        "description",
        "id",
        "introText",
        "isDemo",
        "mode",
        "name",
        "passPercent",
        "ranks",
        "ranksCount",
        "situationCount",
        "stats",
        "tier",
      ],
      "SIM-3 detail key set",
    );
    assert.deepEqual(
      keys(det.archetypes[0]),
      ["desc", "emoji", "key", "name"],
      "SIM-3 archetype preview has no strengths or growth",
    );

    // SIM-4 paywall on start
    const paid = await U("POST", "/simulator-attempts/start", { simulatorId: premium.id });
    assert.equal(paid.status, 403, "SIM-4 paywall");
    assert.equal(paid.body.message, "Bu simulyator premium — tarifni yangilang");
    assert.equal(
      (await P("POST", "/simulator-attempts/start", { simulatorId: premium.id })).status,
      201,
      "SIM-4 premium user",
    );
    assert.equal(
      (await U("POST", "/simulator-attempts/start", { simulatorId: "nope" })).status,
      404,
      "SIM-4 unknown",
    );

    const st = await U("POST", "/simulator-attempts/start", { simulatorId: free.id });
    assert.equal(st.status, 201);
    assert.deepEqual(
      keys(d(st)),
      ["attemptId", "done", "index", "situation", "startedAt", "statDefs", "stats", "total"],
      "SIM-4 start key set",
    );
    assert.equal(d(st).total, 2);
    assert.equal(d(st).done, false);
    assert.deepEqual(
      keys(d(st).situation),
      ["choices", "content", "id", "index", "order"],
      "SIM-4 situation key set",
    );
    assert.deepEqual(
      keys(d(st).situation.choices[0]),
      ["id", "order", "text"],
      "SIM-4 choices carry no statEffects",
    );
    const attemptId = d(st).attemptId;
    const s1 = d(st).situation;
    const c1 = s1.choices[0].id;

    // SIM-5 choose
    assert.equal(
      (
        await U("POST", `/simulator-attempts/${attemptId}/choice`, {
          situationId: s1.id,
          choiceId: "nope",
        })
      ).status,
      400,
      "SIM-5 unknown choice",
    );
    assert.equal(
      (
        await V("POST", `/simulator-attempts/${attemptId}/choice`, {
          situationId: s1.id,
          choiceId: c1,
        })
      ).status,
      403,
      "SIM-5 other user",
    );
    const ch1 = await U("POST", `/simulator-attempts/${attemptId}/choice`, {
      situationId: s1.id,
      choiceId: c1,
    });
    assert.equal(ch1.status, 201, "SIM-5 choose");
    assert.deepEqual(
      keys(d(ch1)),
      ["done", "index", "situation", "stats", "total"],
      "SIM-5 choose key set",
    );
    assert.equal(d(ch1).stats.bilim, 80, "SIM-5 effect applied (50 + 30)");
    assert.equal(d(ch1).index, 1);
    const again = await U("POST", `/simulator-attempts/${attemptId}/choice`, {
      situationId: s1.id,
      choiceId: c1,
    });
    assert.equal(d(again).stats.bilim, 80, "SIM-5 same situation is not applied twice (P6)");

    const ch2 = await U("POST", `/simulator-attempts/${attemptId}/choice`, {
      situationId: d(ch1).situation.id,
      choiceId: d(ch1).situation.choices[0].id,
    });
    assert.equal(d(ch2).done, true, "SIM-5 last situation completes the list");
    assert.equal(d(ch2).situation, null);

    // SIM-7 finish and result
    const fin = await U("POST", `/simulator-attempts/${attemptId}/finish`);
    assert.equal(fin.status, 201);
    assert.deepEqual(
      keys(d(fin)),
      ["attemptId", "mode", "rank", "score", "statDefs", "stats", "status"],
      "SIM-7 finish key set",
    );
    assert.equal(d(fin).mode, "sim");
    assert.equal(d(fin).status, "completed");
    const res = d(await U("GET", `/simulator-attempts/${attemptId}/result`));
    assert.deepEqual(
      keys(res),
      ["attemptId", "finishedAt", "mode", "rank", "score", "startedAt", "stats", "status"],
      "SIM-7 result key set",
    );
    const fin2 = d(await U("POST", `/simulator-attempts/${attemptId}/finish`));
    assert.equal(fin2.status, "completed");
    const res2 = d(await U("GET", `/simulator-attempts/${attemptId}/result`));
    assert.equal(res2.finishedAt, res.finishedAt, "SIM-8 finish twice keeps finishedAt (O3 guard)");
    assert.equal(
      (await V("GET", `/simulator-attempts/${attemptId}/result`)).status,
      403,
      "SIM-7 other user result",
    );

    const mine = d(await U("GET", "/simulator-attempts"));
    assert.equal(mine.length, 1);
    assert.deepEqual(
      keys(mine[0]),
      ["attemptId", "finishedAt", "mode", "rank", "score", "simulatorName", "startedAt", "status"],
      "SIM-10 mine key set",
    );
    assert.equal(mine[0].simulatorName, "Bepul");

    // SIM-9 psycho: archetype result, no score
    const ps = d(await U("POST", "/simulator-attempts/start", { simulatorId: psycho.id }));
    const pc = ps.situation.choices[0].id;
    await U("POST", `/simulator-attempts/${ps.attemptId}/choice`, {
      situationId: ps.situation.id,
      choiceId: pc,
    });
    const pf = await U("POST", `/simulator-attempts/${ps.attemptId}/finish`);
    assert.deepEqual(
      keys(d(pf)),
      ["archetype", "attemptId", "mode", "statDefs", "status", "traits"],
      "SIM-9 psycho finish key set",
    );
    assert.equal(d(pf).mode, "psycho");
    assert.equal(d(pf).status, "completed");
  } finally {
    await api.stop();
  }
});
