/**
 * L2-1 characterization (exam-reports, brand, courses): written on the old code, must pass unchanged after the L3 move.
 * E2E through the real server. Every response is checked by its complete key set (the move must not drop a column).
 * Envelope: { status_code, data, message }; `d(r)` returns the data part.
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

// ───────────────────────── exam-reports ─────────────────────────
test("L2-1 characterization: exam-reports", async (t) => {
  if (prerequisitesMissing()) return t.skip();
  const api = await startApi({ portBase: 10300, tag: "l21er" });
  const { BASE, prisma } = api;
  try {
    const admin = await adminOf(BASE, prisma, 999310001);
    const U = send(
      BASE,
      (await login(BASE, { id: 999310002, first_name: "U", language_code: "uz" })).H,
    );
    const V = send(
      BASE,
      (await login(BASE, { id: 999310003, first_name: "V", language_code: "uz" })).H,
    );

    assert.equal(
      (await fetch(`${BASE}/exam-reports/approved`)).status,
      401,
      "ER-1 approved needs auth",
    );
    assert.equal((await fetch(`${BASE}/exam-reports/mine`)).status, 401, "ER-10 mine needs auth");

    const text = "Tenglamani yeching: x^2 - 5x + 6 = 0";
    const bad = await U("POST", "/exam-reports", { examName: "Milliy", text, status: "approved" });
    assert.equal(bad.status, 400, "ER-2 strictBody rejects extra key");
    assert.equal(
      (await U("POST", "/exam-reports", { examName: "Milliy", text: "qisqa" })).status,
      400,
      "ER-3",
    );

    const created = await U("POST", "/exam-reports", { examName: "Milliy", text });
    assert.equal(created.status, 201, "ER-4");
    assert.deepEqual(keys(d(created)), ["id", "status"], "ER-4 submit key set");
    assert.equal(d(created).status, "pending");
    const id = d(created).id;

    const dup = await U("POST", "/exam-reports", {
      examName: "Milliy",
      text: "TENGLAMANI yeching x 2 - 5x+6=0!",
    });
    assert.equal(dup.status, 409, "ER-6 dedupeKey normalises case and punctuation");
    assert.equal(dup.body.message, "Bu savol allaqachon yuborilgan", "ER-6 message");

    const mine = d(await U("GET", "/exam-reports/mine"));
    assert.equal(mine.length, 1);
    assert.deepEqual(keys(mine[0]), ["createdAt", "examName", "id", "status"], "ER-9 mine key set");

    assert.equal(d(await V("GET", "/exam-reports/mine")).length, 0, "ER-9 others' rows hidden");

    const pendingPublic = d(await U("GET", "/exam-reports/approved"));
    assert.equal(pendingPublic.length, 0, "ER-11 pending not public");

    const adminList = d(await admin("GET", "/admin/exam-reports?status=pending"));
    assert.equal(adminList.length, 1, "ER-14 status filter");
    assert.deepEqual(
      keys(adminList[0]),
      [
        "createdAt",
        "dedupeKey",
        "examName",
        "id",
        "reviewNote",
        "reviewedAt",
        "reviewedBy",
        "status",
        "text",
        "userId",
      ],
      "ER-14 admin list key set (full Prisma row)",
    );
    assert.equal(
      (await U("GET", "/admin/exam-reports")).status,
      403,
      "ER-13 admin list needs admin",
    );

    assert.equal(
      (await U("PATCH", `/admin/exam-reports/${id}`, { status: "approved" })).status,
      403,
      "ER-19",
    );
    assert.equal(
      (await admin("PATCH", "/admin/exam-reports/nope", { status: "rejected" })).status,
      404,
      "ER-17",
    );

    const rev = await admin("PATCH", `/admin/exam-reports/${id}`, {
      status: "approved",
      note: "ok",
    });
    assert.equal(rev.status, 200, "ER-15");
    assert.deepEqual(keys(d(rev)), ["id", "status"], "ER-15 review key set");

    const illegal = await admin("PATCH", `/admin/exam-reports/${id}`, { status: "pending" });
    assert.equal(illegal.status, 400, "ER-16");
    assert.equal(illegal.body.message, "O'tish mumkin emas: approved -> pending");

    const approved = d(await U("GET", "/exam-reports/approved"));
    assert.equal(approved.length, 1, "ER-11 approved public");
    assert.deepEqual(
      keys(approved[0]),
      ["examName", "id", "reviewedAt", "text"],
      "ER-11 public key set",
    );
    assert.equal(
      d(await U("GET", "/exam-reports/approved?exam=Boshqa")).length,
      0,
      "ER-12 filter by exam query",
    );

    // ER-7 daily limit: 10 accepted, 11th refused
    const W = send(
      BASE,
      (await login(BASE, { id: 999310004, first_name: "W", language_code: "uz" })).H,
    );
    for (let i = 0; i < 10; i++) {
      const r = await W("POST", "/exam-reports", {
        examName: "Milliy",
        text: `Savol raqami ${i} uchun matn yetarli`,
      });
      assert.equal(r.status, 201, `ER-7 submit ${i}`);
    }
    const over = await W("POST", "/exam-reports", {
      examName: "Milliy",
      text: "Yigirma birinchi savol matni yetarli",
    });
    assert.equal(over.status, 429, "ER-7 daily limit");
    assert.equal(over.body.message, "Kunlik limit tugadi", "ER-7 message");
  } finally {
    await api.stop();
  }
});

// ───────────────────────── brand ─────────────────────────
test("L2-1 characterization: brand", async (t) => {
  if (prerequisitesMissing()) return t.skip();
  const api = await startApi({ portBase: 10320, tag: "l21br" });
  const { BASE, prisma } = api;
  try {
    const admin = await adminOf(BASE, prisma, 999320001);
    const U = send(
      BASE,
      (await login(BASE, { id: 999320002, first_name: "U", language_code: "uz" })).H,
    );

    assert.equal((await fetch(`${BASE}/brand/official`)).status, 401, "BR-1");
    assert.equal(
      (await U("POST", "/admin/brand/assets", { kind: "channel", handle: "@Fake", title: "Fake" }))
        .status,
      403,
      "BR-5",
    );
    assert.equal((await U("GET", "/admin/brand/assets")).status, 403, "BR-5");

    assert.equal(
      (
        await admin("POST", "/admin/brand/assets", {
          kind: "channel",
          handle: "@OliyMatematikaTV",
          title: "x",
          active: false,
        })
      ).status,
      400,
      "BR-6 strictBody",
    );
    assert.equal(
      (
        await admin("POST", "/admin/brand/assets", {
          kind: "chat",
          handle: "@OliyMatematikaTV",
          title: "Oliy",
        })
      ).status,
      400,
      "BR-7",
    );
    assert.equal(
      (await admin("POST", "/admin/brand/assets", { kind: "channel", handle: "a!", title: "Oliy" }))
        .status,
      400,
      "BR-9",
    );
    assert.equal(
      (
        await admin("POST", "/admin/brand/assets", {
          kind: "channel",
          handle: "@OliyMatematikaTV",
          title: "a",
        })
      ).status,
      400,
      "BR-10",
    );

    const created = await admin("POST", "/admin/brand/assets", {
      kind: "channel",
      handle: "https://t.me/@OliyMatematikaTV",
      title: "Oliy Matematika TV",
    });
    assert.equal(created.status, 201, "BR-8");
    assert.deepEqual(
      keys(d(created)),
      ["active", "createdAt", "handle", "id", "kind", "title"],
      "BR-8 create returns the full row",
    );
    assert.equal(d(created).handle, "oliymatematikatv", "BR-8 normalised handle");
    const id = d(created).id;

    assert.equal(
      (
        await admin("POST", "/admin/brand/assets", {
          kind: "channel",
          handle: "@OliyMatematikaTV",
          title: "Oliy Matematika TV",
        })
      ).status,
      409,
      "BR-11 duplicate handle",
    );

    const official = d(await U("GET", "/brand/official"));
    assert.equal(official.length, 1, "BR-2");
    assert.deepEqual(keys(official[0]), ["handle", "kind", "title"], "BR-2 public key set");

    const v = d(await U("GET", `/brand/verify?handle=${encodeURIComponent("@OliyMatematikaTV")}`));
    assert.deepEqual(keys(v), ["kind", "status", "title"], "BR-4 official key set");
    assert.equal(v.status, "official");
    assert.equal(
      d(await U("GET", `/brand/verify?handle=${encodeURIComponent("@OliyMatematikaTV_")}`)).status,
      "not_listed",
      "BR-4",
    );
    assert.equal(
      d(await U("GET", `/brand/verify?handle=${encodeURIComponent("???")}`)).status,
      "invalid",
      "BR-4",
    );

    const off = await admin("PATCH", `/admin/brand/assets/${id}`, { active: false });
    assert.equal(off.status, 200, "BR-12");
    assert.deepEqual(keys(d(off)), ["active", "id"], "BR-12 setActive key set");
    assert.equal(
      (await admin("PATCH", `/admin/brand/assets/${id}`, { active: "no" })).status,
      400,
      "BR-13",
    );
    assert.equal(
      (await admin("PATCH", "/admin/brand/assets/yoq", { active: true })).status,
      404,
      "BR-14",
    );
    assert.equal(d(await U("GET", "/brand/official")).length, 0, "BR-12 inactive hidden");

    const list = d(await admin("GET", "/admin/brand/assets"));
    assert.equal(list.length, 1, "BR-15");
    assert.deepEqual(
      keys(list[0]),
      ["active", "createdAt", "handle", "id", "kind", "title"],
      "BR-15 admin key set",
    );
  } finally {
    await api.stop();
  }
});

// ───────────────────────── courses ─────────────────────────
test("L2-1 characterization: courses", async (t) => {
  if (prerequisitesMissing()) return t.skip();
  const api = await startApi({ portBase: 10330, tag: "l21co" });
  const { BASE, prisma } = api;
  try {
    const admin = await adminOf(BASE, prisma, 999330001);
    const tr = (title) => [{ lang: "uz", title, body: "Matn" }];
    const freeRes = await admin("POST", "/admin/courses", {
      category: "algebra",
      translations: [{ lang: "uz", title: "Bepul kurs", description: "Tavsif" }],
      lessons: [
        { order: 1, tier: "free", translations: tr("Dars 1") },
        { order: 2, tier: "free", translations: tr("Dars 2") },
      ],
    });
    assert.equal(freeRes.status, 201, "course create (free)");
    const free = d(freeRes);
    const premium = d(
      await admin("POST", "/admin/courses", {
        category: "algebra",
        isPremium: true,
        translations: [{ lang: "uz", title: "Premium kurs", description: "Tavsif" }],
        lessons: [{ order: 1, tier: "free", translations: tr("Premium dars") }],
      }),
    );
    const standart = d(
      await admin("POST", "/admin/courses", {
        category: "algebra",
        translations: [{ lang: "uz", title: "Aralash kurs", description: "Tavsif" }],
        lessons: [{ order: 1, tier: "standart", translations: tr("Standart dars") }],
      }),
    );

    const detail0 = await prisma.course.findUnique({
      where: { id: free.id },
      include: { lessons: { orderBy: { order: "asc" } } },
    });
    const [L1, L2] = detail0.lessons.map((l) => l.id);
    const PL = (
      await prisma.course.findUnique({ where: { id: premium.id }, include: { lessons: true } })
    ).lessons[0].id;
    const SL = (
      await prisma.course.findUnique({ where: { id: standart.id }, include: { lessons: true } })
    ).lessons[0].id;

    const U = send(
      BASE,
      (await login(BASE, { id: 999330002, first_name: "U", language_code: "uz" })).H,
    );
    const V = send(
      BASE,
      (await login(BASE, { id: 999330003, first_name: "V", language_code: "uz" })).H,
    );
    const P = send(
      BASE,
      (await login(BASE, { id: 999330004, first_name: "P", language_code: "uz" })).H,
    );
    await prisma.user.updateMany({ where: { telegramId: "999330004" }, data: { isPremium: true } });

    assert.equal((await fetch(`${BASE}/courses`)).status, 401, "CO-1");

    const list = d(await U("GET", "/courses"));
    const item = list.find((c) => c.id === free.id);
    assert.deepEqual(
      keys(item),
      [
        "category",
        "completedCount",
        "description",
        "id",
        "isDemo",
        "isPremium",
        "lessonsCount",
        "percentage",
        "tier",
        "title",
      ],
      "CO-3 list item key set",
    );
    assert.equal(item.lessonsCount, 2);
    assert.equal(item.completedCount, 0);

    // CO-11 / CO-7 paywall on start and on read
    assert.equal(
      (await U("POST", "/lesson-attempts/start", { lessonId: PL })).status,
      403,
      "CO-11",
    );
    assert.equal((await U("GET", `/lessons/${PL}`)).status, 403, "CO-7");
    assert.equal((await U("GET", `/lessons/${SL}`)).status, 403, "CO-8 lesson tier standart");
    assert.equal((await P("GET", `/lessons/${PL}`)).status, 200, "CO-9 premium user");

    // CO-12 start idempotent, key set
    const s1 = await U("POST", "/lesson-attempts/start", { lessonId: L1 });
    assert.equal(s1.status, 201, "CO-12");
    assert.deepEqual(
      keys(d(s1)),
      ["attemptId", "lessonId", "progressPercent", "startedAt", "status"],
      "CO-12 start key set",
    );
    const s2 = await U("POST", "/lesson-attempts/start", { lessonId: L1 });
    assert.equal(d(s2).attemptId, d(s1).attemptId, "CO-12 idempotent");
    assert.equal(
      (await U("POST", "/lesson-attempts/start", { lessonId: "nope" })).status,
      404,
      "CO-13",
    );

    const lesson = d(await U("GET", `/lessons/${L1}`));
    assert.deepEqual(
      keys(lesson),
      ["body", "courseId", "id", "order", "progressPercent", "status", "tier", "title"],
      "CO-6 lesson key set (no steps when stepsJson is empty)",
    );
    assert.equal(lesson.status, "in_progress");

    // CO-14 / CO-15 / CO-16 / CO-17 complete
    const attemptId = d(s1).attemptId;
    assert.equal((await V("POST", `/lesson-attempts/${attemptId}/complete`)).status, 403, "CO-16");
    assert.equal((await U("POST", "/lesson-attempts/nope/complete")).status, 403, "CO-17");
    const c1 = await U("POST", `/lesson-attempts/${attemptId}/complete`);
    assert.equal(c1.status, 201, "CO-14");
    assert.deepEqual(
      keys(d(c1)),
      ["attemptId", "finishedAt", "lessonId", "progressPercent", "status"],
      "CO-14 complete key set",
    );
    assert.equal(d(c1).status, "completed");
    assert.equal(d(c1).progressPercent, 100);
    const c2 = await U("POST", `/lesson-attempts/${attemptId}/complete`);
    assert.equal(d(c2).finishedAt, d(c1).finishedAt, "CO-15 status guard keeps finishedAt");

    const prog = d(await U("GET", "/courses/me/progress"));
    const row = prog.find((p) => p.courseId === free.id);
    assert.deepEqual(
      keys(row),
      ["completed", "courseId", "percentage", "total"],
      "CO-18 progress key set",
    );
    assert.deepEqual([row.total, row.completed, row.percentage], [2, 1, 50], "CO-18 values");

    const det = d(await U("GET", `/courses/${free.id}`));
    assert.deepEqual(
      keys(det),
      [
        "category",
        "description",
        "id",
        "isDemo",
        "isPremium",
        "lessons",
        "lessonsCount",
        "tier",
        "title",
      ],
      "CO-4 detail key set",
    );
    assert.deepEqual(
      keys(det.lessons[0]),
      ["completed", "id", "order", "tier", "title"],
      "CO-4 lesson item key set",
    );
    assert.equal(det.lessons.find((l) => l.id === L1).completed, true);
    assert.equal((await U("GET", "/courses/nope")).status, 404, "CO-5");
  } finally {
    await api.stop();
  }
});
