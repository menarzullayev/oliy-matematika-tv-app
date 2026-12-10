/**
 * L2-8 characterization (user feature: profile, referral, groups, streak freeze, quests, calendar, path, notify,
 * exam date, readiness, weak topics, leaderboard, prize and admin prize). Written on the old code, must pass unchanged after the move.
 * E2E through the real server; responses are checked by their complete key set. The Telegram avatar proxy is not called here.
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

test("L2-8 characterization: user feature", async (t) => {
  if (prerequisitesMissing()) return t.skip();
  const api = await startApi({ portBase: 10400, tag: "l28usr" });
  const { BASE, prisma } = api;
  try {
    const admin = await adminOf(BASE, prisma, 999400001);
    const ua = await login(BASE, { id: 999400002, first_name: "U", language_code: "uz" });
    const U = send(BASE, ua.H);
    const va = await login(BASE, { id: 999400003, first_name: "V", language_code: "uz" });
    const V = send(BASE, va.H);
    const uid = (await prisma.user.findUnique({ where: { telegramId: "999400002" } })).id;

    assert.equal((await fetch(`${BASE}/user/stats`)).status, 401, "U-1 auth required");

    // U-2 referral and claim rules
    const ref = d(await U("GET", "/user/referral"));
    assert.deepEqual(keys(ref), ["code", "count", "link", "rewardDays"], "U-2 referral key set");
    assert.equal(ref.code, `ref_${uid}`);
    assert.equal(
      (await V("POST", "/referral/claim", { code: "garbage" })).status,
      400,
      "U-3 invalid code",
    );
    const self = await V("POST", "/referral/claim", {
      code: `ref_${(await prisma.user.findUnique({ where: { telegramId: "999400003" } })).id}`,
    });
    assert.equal(self.status, 400, "U-3 self referral");
    assert.equal(self.body.message, "O'zini taklif qilib bo'lmaydi");
    const claimed = d(await V("POST", "/referral/claim", { code: ref.code }));
    assert.deepEqual(
      keys(claimed),
      ["claimed", "referrerId", "rewardDays", "welcomeDays"],
      "U-3 claim key set",
    );
    assert.equal(claimed.claimed, true);
    const again = d(await V("POST", "/referral/claim", { code: ref.code }));
    assert.deepEqual(again, { claimed: false, reason: "already_referred" }, "U-3 second claim");
    assert.equal(d(await U("GET", "/user/referral")).count, 1, "U-2 count");

    // U-4 / U-5 profile
    const stats = d(await U("GET", "/user/stats"));
    assert.deepEqual(
      keys(stats),
      [
        "avgPercent",
        "bestPercent",
        "certificates",
        "lessonsCompleted",
        "simulatorsCompleted",
        "streak",
        "testsCompleted",
      ],
      "U-4 stats key set",
    );
    const dc = d(await U("GET", "/user/daily-challenge"));
    assert.deepEqual(keys(dc), ["completedToday", "done", "target"], "U-5 daily challenge key set");
    assert.equal(dc.target, 1);

    // U-6 groups
    const created = d(await U("POST", "/groups", { name: "Jamoa A" }));
    assert.deepEqual(keys(created), ["code", "id", "name"], "U-6 create key set");
    assert.equal((await U("POST", "/groups", { name: "a" })).status, 400, "U-6 short name");
    const me = d(await U("GET", "/groups/me"));
    assert.deepEqual(keys(me), ["group", "members"], "U-6 me key set");
    assert.equal(me.group.code, created.code, "U-6 owner sees the code");
    assert.equal(me.group.isOwner, true);
    const joined = d(await V("POST", "/groups/join", { code: created.code }));
    assert.deepEqual(keys(joined), ["code", "id", "joined", "name"], "U-6 join key set");
    assert.equal(joined.joined, true);
    assert.equal(
      d(await V("POST", "/groups/join", { code: created.code })).joined,
      false,
      "U-6 join again",
    );
    assert.equal(
      (await V("POST", "/groups/join", { code: "NOPE0000" })).status,
      404,
      "U-6 unknown code",
    );
    const vme = d(await V("GET", "/groups/me"));
    assert.equal(vme.group.code, null, "U-6 member does not see the code");
    assert.equal(vme.group.isOwner, false);
    assert.equal(
      (await U("POST", `/groups/${created.id}/leave`)).status,
      403,
      "U-6 owner cannot leave",
    );
    assert.deepEqual(
      d(await V("POST", `/groups/${created.id}/leave`)),
      { left: true },
      "U-6 member leaves",
    );
    const lb = d(await U("GET", "/groups/leaderboard"));
    assert.deepEqual(keys(lb), ["groups"], "U-6 leaderboard key set");
    assert.deepEqual(
      keys(lb.groups[0]),
      ["id", "memberCount", "name", "rank", "totalScore"],
      "U-6 group row key set",
    );

    // U-7 freeze, U-8 quests, U-9 calendar
    const fr = d(await U("GET", "/user/freeze"));
    assert.deepEqual(keys(fr), ["bonus", "weeklyLeft"], "U-7 freeze key set");
    assert.equal(fr.weeklyLeft, 1);
    const use = await U("POST", "/user/freeze/use");
    assert.equal(use.status, 201, "U-7 freeze used (no activity yesterday)");
    assert.deepEqual(keys(d(use)), ["frozen", "source"], "U-7 use key set");
    assert.equal(d(use).source, "weekly");
    assert.equal(
      (await U("POST", "/user/freeze/use")).status,
      400,
      "U-7 the same day cannot be frozen twice",
    );
    const quests = d(await U("GET", "/user/quests"));
    assert.deepEqual(
      keys(quests),
      ["allDone", "claimable", "claimed", "quests", "rewardDays", "rewardIn", "streak"],
      "U-8 quests key set",
    );
    assert.deepEqual(
      keys(quests.quests[0]),
      ["done", "key", "progress", "target"],
      "U-8 quest key set",
    );
    assert.equal(quests.quests.length, 3);
    assert.equal((await U("POST", "/user/quests/claim")).status, 400, "U-8 claim before all done");
    const cal = d(await U("GET", "/user/calendar"));
    assert.deepEqual(keys(cal), ["activeDays", "days"], "U-9 calendar key set");
    assert.deepEqual(keys(cal.days[0]), ["count", "day", "frozen"], "U-9 day key set");
    assert.equal(cal.days.length, 84);

    // U-10 path, U-11 notify, U-12 exam date, U-13 readiness, U-14 weak topics, U-15 count, U-16 announcements, U-17 leaderboard, U-18 rank
    const path = d(await U("GET", "/user/path"));
    assert.deepEqual(keys(path), ["module", "nodes", "progress"], "U-10 path key set");
    assert.deepEqual(
      d(await U("GET", "/user/notify")),
      { notifyOptOut: false },
      "U-11 notify default",
    );
    assert.deepEqual(
      d(await U("PATCH", "/user/notify", { optOut: true })),
      { notifyOptOut: true },
      "U-11 opt out",
    );
    assert.deepEqual(d(await U("PATCH", "/user/notify", { optOut: false })), {
      notifyOptOut: false,
    });
    const ed = d(await U("PATCH", "/user/exam-date", { date: "2027-05-01T00:00:00.000Z" }));
    assert.deepEqual(keys(ed), ["date"], "U-12 exam date key set");
    assert.equal(ed.date, "2027-05-01T00:00:00.000Z");
    assert.equal(d(await U("GET", "/user/exam-date")).date, "2027-05-01T00:00:00.000Z");
    assert.equal(
      (await U("PATCH", "/user/exam-date", { date: "nope" })).status,
      400,
      "U-12 bad date",
    );
    assert.deepEqual(
      d(await U("PATCH", "/user/exam-date", { date: null })),
      { date: null },
      "U-12 clear",
    );
    const rd = d(await U("GET", "/user/readiness"));
    assert.deepEqual(keys(rd), ["minTests", "ready", "testsCompleted"], "U-13 readiness key set");
    assert.equal(rd.ready, false);
    const wt = d(await U("GET", "/user/weak-topics?lang=uz"));
    assert.deepEqual(keys(wt), ["minAnswers", "ready", "topics"], "U-14 weak topics key set");
    assert.deepEqual(keys(d(await U("GET", "/user/count"))), ["count"], "U-15 count key set");
    assert.ok(
      Array.isArray(d(await U("GET", "/announcements?lang=uz"))),
      "U-16 announcements array",
    );
    const board = d(await U("GET", "/leaderboard?period=week"));
    assert.deepEqual(keys(board), ["leaderboard", "period"], "U-17 leaderboard key set");
    assert.deepEqual(
      keys(d(await U("GET", "/user/rank?period=all"))),
      ["rank"],
      "U-18 rank key set",
    );

    // U-19 prize and admin prize
    const wp = d(await U("GET", "/leaderboard/weekly-prize"));
    assert.deepEqual(
      keys(wp),
      ["enabled", "leaderboard", "myRank", "myScore", "prizes", "weekEnd", "weekStart"],
      "U-19 weekly prize key set",
    );
    assert.equal(
      (await U("GET", "/admin/prize-settings")).status,
      403,
      "U-19 prize settings need admin",
    );
    const ps = d(await admin("GET", "/admin/prize-settings"));
    assert.deepEqual(
      keys(ps),
      [
        "activeTests",
        "enabled",
        "id",
        "passPercent",
        "prize1",
        "prize2",
        "prize3",
        "refCapWeekly",
        "refWeight",
        "testCapWeekly",
        "testWeight",
        "updatedAt",
      ],
      "U-19 settings key set",
    );
    const ps2 = d(await admin("PATCH", "/admin/prize-settings", { prize1: 777, notAField: 1 }));
    assert.equal(ps2.prize1, 777, "U-19 update keeps known fields");
    assert.equal(ps2.notAField, undefined, "U-19 unknown fields are ignored");
    assert.ok(Array.isArray(d(await admin("GET", "/admin/weekly-winners"))), "U-19 winners array");
  } finally {
    await api.stop();
  }
});
