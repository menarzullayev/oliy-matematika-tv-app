/**
 * [haftalik mukofot] Prize scoring E2E (real HTTP + DB). Invariantlar:
 *
 *   B1 — ARALASH BALL: score = faol_referal×refWeight + o'tgan_test×testWeight (cap bilan).
 *   F1 — FRAUD-GATE: referal FAQAT do'st >= activeTests real test yechganда sanaladi
 *        (nofaol do'st refCount'ga KIRMAYDI). Bu pul mukofoti bilan KRITIK.
 *   N1 — NEWNESS: 24 soatdan eski user referal bo'la olmaydi (not_new).
 *
 * MUTATSIYA-TASDIQ: user/prize.service.ts `userWeekly` dagi `cnt >= s.activeTests` gate'ini
 * olib tashlansa (har referal sanaladi) F1 yiqiladi (nofaol do'st ham refCount'ga kiradi).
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

test("prize: aralash ball, fraud-gate (faol do'st), newness gate", async (t) => {
  const missing = prerequisitesMissing();
  if (missing) {
    t.skip(`${missing} — o'tkazib yuborildi`);
    return;
  }

  const api = await startApi({ portBase: 9800, tag: "prize" });
  const { BASE, prisma } = api;

  try {
    const R = await login(BASE, { id: 999001001, first_name: "Referrer", language_code: "uz" });
    const A = await login(BASE, { id: 999001002, first_name: "FriendActive", language_code: "uz" });
    const B = await login(BASE, { id: 999001003, first_name: "FriendIdle", language_code: "uz" });
    const rUser = await prisma.user.findFirst({
      where: { telegramId: "999001001" },
      select: { id: true },
    });
    const aUser = await prisma.user.findFirst({
      where: { telegramId: "999001002" },
      select: { id: true },
    });

    // Sozlamalar (default): refWeight=50, testWeight=5, activeTests=2, passPercent=60, caps 20/50.
    const s = await prisma.prizeSettings.upsert({
      where: { id: "singleton" },
      update: {},
      create: { id: "singleton" },
    });

    const now = new Date();
    // Do'st A — FAOL (>=2 real test). Do'st B — hech narsa.
    for (let i = 0; i < 2; i++) {
      await prisma.attempt.create({
        data: {
          userId: aUser.id,
          kind: "attestatsiya",
          status: "completed",
          finishedAt: now,
          percentage: 80,
          score: 16,
        },
      });
    }
    // Referrer R — shu haftada 2 ta o'tgan test (testPoints uchun).
    for (let i = 0; i < 2; i++) {
      await prisma.attempt.create({
        data: {
          userId: rUser.id,
          kind: "attestatsiya",
          status: "completed",
          finishedAt: now,
          percentage: 80,
          score: 16,
        },
      });
    }

    // A va B — R tomonidan taklif qilinadi (ikkalasi yangi → claim muvaffaqiyatli).
    const code = "ref_" + rUser.id;
    const claimA = await POST(BASE, A.H)("/referral/claim", { code });
    const claimB = await POST(BASE, B.H)("/referral/claim", { code });
    assert.equal(claimA.body.data?.claimed, true, `A claim: ${JSON.stringify(claimA.body)}`);
    assert.equal(claimB.body.data?.claimed, true, `B claim: ${JSON.stringify(claimB.body)}`);

    // ─── B1 + F1: R ning haftalik bali ───
    const lb = await GET(BASE, R.H)("/leaderboard/weekly-prize");
    assert.equal(lb.status, 200, `lb: ${JSON.stringify(lb.body)}`);
    const meR = lb.body.data.leaderboard.find((r) => r.userId === rUser.id);
    assert.ok(meR, "R reytingда bor");
    // F1: faqat A faol (2 test), B nofaol (0) → refCount = 1
    assert.equal(meR.refCount, 1, `F1: faqat FAOL do'st sanaladi (oldi: ${meR.refCount})`);
    // testPoints = 2 test × 5 = 10 (cap 50 dan past)
    assert.equal(meR.testPoints, 2 * s.testWeight, `B1: testPoints (oldi: ${meR.testPoints})`);
    // score = 1×50 + 10 = 60
    const expected = 1 * s.refWeight + 2 * s.testWeight;
    assert.equal(meR.score, expected, `B1: aralash ball = ${expected} (oldi: ${meR.score})`);
    assert.ok(meR.score > meR.testPoints, "B1: referal ballni ustun oshiradi");

    // ─── N1: eski user referal bo'la olmaydi ───
    const O = await login(BASE, { id: 999001004, first_name: "OldUser", language_code: "uz" });
    await prisma.user.update({
      where: { telegramId: "999001004" },
      data: { createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) }, // 2 kun oldin
    });
    const claimO = await POST(BASE, O.H)("/referral/claim", { code });
    assert.equal(claimO.body.data?.claimed, false, "N1: eski user claim rad");
    assert.equal(
      claimO.body.data?.reason,
      "not_new",
      `N1: reason=not_new (oldi: ${claimO.body.data?.reason})`,
    );
  } finally {
    await api.stop();
  }
});
