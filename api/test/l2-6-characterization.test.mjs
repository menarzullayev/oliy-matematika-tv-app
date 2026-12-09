/**
 * L2-6 characterization (live core and duels): written on the old code, must pass unchanged after the L3 move.
 * E2E through the real server; responses are checked by their complete key set.
 * Live answers, completion and session end are socket events (live.gateway.ts): they are not reachable over HTTP and are
 * covered by the existing live e2e suites and by the gateway test plan, not here.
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

async function adminOf(BASE, prisma, id) {
  await login(BASE, { id, first_name: "Adm", language_code: "uz" });
  await prisma.user.updateMany({ where: { telegramId: String(id) }, data: { role: "admin" } });
  return send(BASE, (await login(BASE, { id, first_name: "Adm", language_code: "uz" })).H);
}

test("L2-6 characterization: live core and duels", async (t) => {
  if (prerequisitesMissing()) return t.skip();
  const api = await startApi({ portBase: 10390, tag: "l26liv" });
  const { BASE, prisma } = api;
  try {
    const admin = await adminOf(BASE, prisma, 999390001);
    const U = send(
      BASE,
      (await login(BASE, { id: 999390002, first_name: "U", language_code: "uz" })).H,
    );
    const V = send(
      BASE,
      (await login(BASE, { id: 999390003, first_name: "V", language_code: "uz" })).H,
    );
    const ids = await prisma.question.findMany({
      where: { isDeleted: false, isActive: true, type: "single_choice" },
      include: { options: { where: { isDeleted: false }, orderBy: { order: "asc" } } },
      take: 2,
    });
    assert.equal(ids.length, 2, "seed has two single-choice questions");
    const questionIds = ids.map((q) => q.id);

    assert.equal((await fetch(`${BASE}/live-tests`)).status, 401, "LV-1 auth required");

    // LV-7 admin rights and content
    assert.equal(
      (await U("POST", "/admin/live-tests", { translations: [] })).status,
      403,
      "LV-7 admin only",
    );
    const created = await admin("POST", "/admin/live-tests", {
      questionIds,
      timeLimitMinutes: 10,
      basePoints: 100,
      tier: "free",
      translations: [{ lang: "uz", name: "Jonli test", description: "Tavsif" }],
    });
    assert.equal(created.status, 201, "LV-7 create");
    assert.deepEqual(keys(d(created)), ["id", "questionCount"], "LV-7 create key set");
    assert.equal(d(created).questionCount, 2);
    const liveId = d(created).id;
    const alist = d(await admin("GET", "/admin/live-tests"));
    const arow = alist.find((x) => x.id === liveId);
    assert.deepEqual(
      keys(arow),
      [
        "id",
        "isActive",
        "isPremium",
        "name",
        "questionCount",
        "scheduledTime",
        "sessionCount",
        "tier",
      ],
      "LV-7 admin list key set",
    );

    // LV-2 / LV-3 user views
    const list = d(await U("GET", "/live-tests"));
    const row = list.find((x) => x.id === liveId);
    assert.deepEqual(
      keys(row),
      [
        "basePoints",
        "description",
        "id",
        "isPremium",
        "name",
        "participantCount",
        "perQuestionSeconds",
        "questionCount",
        "scheduledTime",
        "sessionStatus",
        "tier",
        "timeLimitMinutes",
      ].sort(),
      "LV-2 list key set",
    );
    const det = d(await U("GET", `/live-tests/${liveId}`));
    assert.deepEqual(
      keys(det),
      [
        "description",
        "id",
        "isPremium",
        "name",
        "participantCount",
        "perQuestionSeconds",
        "questions",
        "scheduledTime",
        "sessionStatus",
        "tier",
        "timeLimitMinutes",
        "basePoints",
      ].sort(),
      "LV-3 detail key set",
    );
    assert.deepEqual(
      keys(det.questions[0]),
      ["content", "id", "options", "points", "type"],
      "LV-3 question key set",
    );
    assert.deepEqual(
      keys(det.questions[0].options[0]),
      ["id", "order", "text"],
      "LV-3 options carry no isCorrect",
    );
    assert.equal((await U("GET", "/live-tests/nope")).status, 404, "LV-3 unknown");

    // LV-4 join (creates the active session), second join keeps the same session
    const j1 = await U("POST", `/live-tests/${liveId}/join`);
    assert.equal(j1.status, 201, "LV-4 join");
    assert.deepEqual(
      keys(d(j1)),
      ["isCompleted", "liveTestId", "participantId", "score", "sessionId", "status"],
      "LV-4 join key set",
    );
    assert.equal(d(j1).status, "active");
    const j2 = d(await U("POST", `/live-tests/${liveId}/join`));
    assert.equal(j2.sessionId, d(j1).sessionId, "LV-4 same session on second join");
    const vj = d(await V("POST", `/live-tests/${liveId}/join`));
    assert.equal(vj.sessionId, d(j1).sessionId, "LV-4 second participant joins the same session");

    // LV-2 after joins: participantCount and session status
    const after = d(await U("GET", `/live-tests/${liveId}`));
    assert.equal(after.sessionStatus, "active");
    assert.equal(after.participantCount, 2, "LV-3 participant count");

    // LV-5 leaderboards
    const lb = d(await U("GET", `/live-tests/${liveId}/leaderboard`));
    assert.deepEqual(keys(lb), ["leaderboard", "sessionId", "status"], "LV-5 leaderboard key set");
    assert.deepEqual(
      keys(lb.leaderboard[0]),
      ["fullName", "isCompleted", "rank", "score", "userId"],
      "LV-5 row key set",
    );
    assert.equal(lb.leaderboard.length, 2);
    const slb = d(await U("GET", `/live-sessions/${d(j1).sessionId}/leaderboard`));
    assert.deepEqual(
      keys(slb),
      ["leaderboard", "sessionId", "status"],
      "LV-5 session leaderboard key set",
    );
    assert.equal(
      (await U("GET", "/live-sessions/nope/leaderboard")).status,
      404,
      "LV-5 unknown session",
    );

    // LV-6 join of an unknown test
    assert.equal((await U("POST", "/live-tests/nope/join")).status, 404, "LV-6 unknown test join");

    // LV-8 duel start (bot), questions carry no isCorrect
    const dstart = await U("POST", "/duels", { lang: "uz" });
    assert.equal(dstart.status, 201, "LV-8 bot duel start");
    assert.deepEqual(
      keys(d(dstart)),
      ["basePoints", "duelId", "opponentId", "questions", "status", "vsBot"],
      "LV-8 start key set",
    );
    assert.equal(d(dstart).vsBot, true);
    const duelId = d(dstart).duelId;
    const dq = d(dstart).questions[0];
    assert.deepEqual(
      keys(dq),
      ["content", "id", "options", "points", "type"],
      "LV-8 question key set",
    );

    // LV-9 duel answer
    assert.equal(
      (
        await V("POST", `/duels/${duelId}/answer`, {
          questionId: dq.id,
          optionId: dq.options[0].id,
        })
      ).status,
      403,
      "LV-9 not a participant",
    );
    const a1 = await U("POST", `/duels/${duelId}/answer`, {
      questionId: dq.id,
      optionId: dq.options[0].id,
    });
    assert.equal(a1.status, 201, "LV-9 answer");
    assert.deepEqual(
      keys(d(a1)),
      ["explanation", "isCorrect", "opponentId", "score"],
      "LV-9 answer key set",
    );
    assert.equal(d(a1).opponentId, null, "LV-9 bot has no opponent id");
    const a2 = d(
      await U("POST", `/duels/${duelId}/answer`, { questionId: dq.id, optionId: dq.options[0].id }),
    );
    assert.equal(a2.duplicate, true, "LV-9 duplicate answer");
    assert.equal(a2.score, d(a1).score, "LV-9 duplicate does not score again");
    const bad = await U("POST", `/duels/${duelId}/answer`, { questionId: "nope", optionId: "x" });
    assert.equal(bad.status, 400, "LV-9 question not in the duel");
    assert.equal(bad.body.message, "Savol bu duelga tegishli emas");

    // LV-10 finish (bot duel finishes at once), LV-11 result and history
    const fin = await U("POST", `/duels/${duelId}/finish`);
    assert.equal(fin.status, 201, "LV-10 finish");
    assert.deepEqual(
      keys(d(fin)),
      ["duelId", "score1", "score2", "status", "user1", "user2", "vsBot", "winner"],
      "LV-10 finish key set",
    );
    assert.equal(d(fin).status, "finished");
    assert.deepEqual(keys(d(fin).user2), ["fullName", "id"], "LV-10 bot side");
    const res = d(await U("GET", `/duels/${duelId}/result`));
    assert.deepEqual(keys(res), keys(d(fin)), "LV-11 result key set");
    assert.equal((await V("GET", `/duels/${duelId}/result`)).status, 403, "LV-11 other user");
    const hist = d(await U("GET", "/duels"));
    assert.deepEqual(keys(hist), ["items", "stats"], "LV-11 history key set");
    assert.deepEqual(
      keys(hist.items[0]),
      ["duelId", "finishedAt", "foeScore", "myScore", "opponentName", "outcome", "vsBot"],
      "LV-11 history item key set",
    );
    assert.deepEqual(
      keys(hist.stats),
      ["draws", "losses", "total", "winRate", "wins"],
      "LV-11 stats key set",
    );

    // LV-12 matchmaking queue (sequential)
    const q1 = d(await U("POST", "/duels/queue", { lang: "uz" }));
    assert.deepEqual(q1, { matched: false, queued: true }, "LV-12 first player queues");
    assert.deepEqual(
      d(await U("GET", "/duels/queue/status?lang=uz")),
      { matched: false, queued: true },
      "LV-12 status queued",
    );
    const q2 = d(await V("POST", "/duels/queue", { lang: "uz" }));
    assert.equal(q2.matched, true, "LV-12 second player is matched");
    assert.deepEqual(
      keys(q2.duel),
      ["basePoints", "duelId", "opponentId", "opponentName", "questions", "status", "vsBot"],
      "LV-12 matched duel key set",
    );
    const u2 = d(await U("GET", "/duels/queue/status?lang=uz"));
    assert.equal(u2.matched, true, "LV-12 first player sees the match");
    assert.equal(u2.duel.duelId, q2.duel.duelId, "LV-12 same duel for both");
    assert.deepEqual(d(await U("DELETE", "/duels/queue")), { left: true }, "LV-12 leave");
  } finally {
    await api.stop();
  }
});
