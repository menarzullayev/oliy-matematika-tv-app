/**
 * L2-1 in-process unit tests (exam-reports, brand, courses): services over a fake port, Prisma adapters over a fake
 * PrismaService. In-process, so coverage measures them (the e2e suites run the API in a child process).
 */
import { expect, test } from "vitest";
import { ExamReportsService } from "../src/exam-reports/application/exam-reports.service.ts";
import { PrismaExamReportsRepository } from "../src/exam-reports/infrastructure/prisma-exam-reports.repository.ts";
import { BrandService } from "../src/brand/application/brand.service.ts";
import { PrismaBrandRepository } from "../src/brand/infrastructure/prisma-brand.repository.ts";
import { CoursesService } from "../src/courses/application/courses.service.ts";
import { PrismaCoursesRepository } from "../src/courses/infrastructure/prisma-courses.repository.ts";
import { hasPremiumAccess, lessonRequiresPremium } from "../src/courses/domain/access.ts";

async function errorOf(p) {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected a rejection");
}

const TEXT = "Tenglamani yeching: x^2 - 5x + 6 = 0";

// ───────── exam-reports ─────────
function fakeExamRepo(over = {}) {
  const calls = [];
  return {
    calls,
    repo: {
      submitWithDailyLimit: async (input) => {
        calls.push(input);
        return over.submit ?? { kind: "created", row: { id: "r1", status: "pending" } };
      },
      findMine: async (u) => (calls.push(u), [{ id: "r1" }]),
      findApprovedPublic: async (e) => (calls.push(e), []),
      listForAdmin: async (s) => (calls.push(s), [{ id: "r1" }]),
      findById: async () => over.cur ?? null,
      reviewIfStatusUnchanged: async (i) => (calls.push(i), over.ok ?? true),
    },
  };
}

test("exam-reports service: submit maps limit to 429, duplicate to 409, created to {id, status}", async () => {
  const day = new Date("2026-01-02T00:00:00Z");
  const ok = fakeExamRepo();
  expect(
    await new ExamReportsService(ok.repo).submit("u1", { examName: "Milliy", text: TEXT }, day),
  ).toEqual({
    id: "r1",
    status: "pending",
  });
  expect(ok.calls[0].windowStart.getTime()).toBe(day.getTime() - 86_400_000);
  expect(ok.calls[0].dailyLimit).toBe(10);
  expect(ok.calls[0].dedupeKey).toHaveLength(32);

  const limited = new ExamReportsService(fakeExamRepo({ submit: { kind: "limit" } }).repo);
  const e1 = await errorOf(limited.submit("u1", { examName: "Milliy", text: TEXT }));
  expect(e1.getStatus()).toBe(429);
  const dup = new ExamReportsService(fakeExamRepo({ submit: { kind: "duplicate" } }).repo);
  const e2 = await errorOf(dup.submit("u1", { examName: "Milliy", text: TEXT }));
  expect(e2.getStatus()).toBe(409);
});

test("exam-reports service: submit rejects extra keys and short text before the port", async () => {
  const f = fakeExamRepo();
  const svc = new ExamReportsService(f.repo);
  expect(
    (
      await errorOf(svc.submit("u1", { examName: "Milliy", text: TEXT, status: "approved" }))
    ).getStatus(),
  ).toBe(400);
  expect((await errorOf(svc.submit("u1", { examName: "Milliy", text: "qisqa" }))).getStatus()).toBe(
    400,
  );
  expect(f.calls).toHaveLength(0);
});

test("exam-reports service: publicList cleans the filter; mine and adminList pass through", async () => {
  const f = fakeExamRepo();
  const svc = new ExamReportsService(f.repo);
  await svc.publicList("  Milliy\u0007  ");
  await svc.publicList(undefined);
  expect(f.calls[0]).toBe("Milliy");
  expect(f.calls[1]).toBeUndefined();
  expect(await svc.mine("u1")).toEqual([{ id: "r1" }]);
  expect(await svc.adminList("pending")).toEqual([{ id: "r1" }]);
  expect(f.calls.at(-1)).toBe("pending");
});

test("exam-reports service: review maps missing, illegal transition, lost race and success", async () => {
  const svc = new ExamReportsService(fakeExamRepo().repo);
  expect((await errorOf(svc.review("a", "x", { status: "approved" }))).getStatus()).toBe(404);

  const pending = new ExamReportsService(fakeExamRepo({ cur: { status: "pending" } }).repo);
  expect((await errorOf(pending.review("a", "x", { status: "taken_down" }))).getStatus()).toBe(400);

  const raced = new ExamReportsService(
    fakeExamRepo({ cur: { status: "pending" }, ok: false }).repo,
  );
  expect((await errorOf(raced.review("a", "x", { status: "approved" }))).getStatus()).toBe(400);

  const done = new ExamReportsService(fakeExamRepo({ cur: { status: "pending" } }).repo);
  expect(await done.review("a", "x", { status: "approved", note: "  ok  " })).toEqual({
    id: "x",
    status: "approved",
  });
});

function fakePrisma(over = {}) {
  const log = [];
  const prisma = {
    log,
    examReport: {
      count: async (a) => (log.push(["count", a]), over.count ?? 0),
      findUnique: async (a) => (log.push(["findUnique", a]), over.dup ?? null),
      create: async (a) => (log.push(["create", a]), { id: "n1", ...a.data, status: "pending" }),
      findMany: async (a) => (log.push(["findMany", a]), []),
      updateMany: async (a) => (log.push(["updateMany", a]), { count: over.updated ?? 1 }),
    },
    brandAsset: {
      findMany: async (a) => (log.push(["brand.findMany", a]), []),
      findUnique: async (a) => (log.push(["brand.findUnique", a]), over.brand ?? null),
      create: async (a) => (log.push(["brand.create", a]), { id: "b1", ...a.data, active: true }),
      updateMany: async (a) => (log.push(["brand.updateMany", a]), { count: over.brandCount ?? 1 }),
    },
    $transaction: async (fn) => fn(prisma),
  };
  return prisma;
}

test("exam-reports adapter: submit runs count, duplicate check and create in one transaction, in that order", async () => {
  const p = fakePrisma();
  const repo = new PrismaExamReportsRepository(p);
  const input = {
    userId: "u1",
    examName: "M",
    text: TEXT,
    dedupeKey: "k",
    windowStart: new Date(0),
    dailyLimit: 10,
  };
  const out = await repo.submitWithDailyLimit(input);
  expect(out.kind).toBe("created");
  expect(out.row.status).toBe("pending");
  expect(p.log.map((x) => x[0])).toEqual(["count", "findUnique", "create"]);

  const limited = new PrismaExamReportsRepository(fakePrisma({ count: 10 }));
  expect(await limited.submitWithDailyLimit(input)).toEqual({ kind: "limit" });
  const dup = new PrismaExamReportsRepository(fakePrisma({ dup: { id: "old" } }));
  expect(await dup.submitWithDailyLimit(input)).toEqual({ kind: "duplicate" });
});

test("exam-reports adapter: review updates only the status it read; count 1 is success", async () => {
  const p = fakePrisma({ updated: 0 });
  const repo = new PrismaExamReportsRepository(p);
  const input = {
    id: "x",
    fromStatus: "pending",
    toStatus: "approved",
    reviewedBy: "a",
    reviewNote: null,
    reviewedAt: new Date(0),
  };
  expect(await repo.reviewIfStatusUnchanged(input)).toBe(false);
  expect(p.log[0][1].where).toEqual({ id: "x", status: "pending" });
  expect(
    await new PrismaExamReportsRepository(fakePrisma({ updated: 1 })).reviewIfStatusUnchanged(
      input,
    ),
  ).toBe(true);
});

// ───────── brand ─────────
function fakeBrandRepo(over = {}) {
  return {
    listActiveOfficial: async () => [{ kind: "channel", handle: "h", title: "t" }],
    listActiveForVerify: async () => [
      { handle: "oliymatematikatv", kind: "channel", title: "Oliy", active: true },
    ],
    findByHandle: async () => over.existing ?? null,
    create: async (i) => ({ id: "b1", ...i, active: true, createdAt: new Date(0) }),
    setActive: async () => over.count ?? 1,
    listAll: async () => [],
  };
}

test("brand service: create validates kind, handle and title, refuses a duplicate handle", async () => {
  const svc = new BrandService(fakeBrandRepo());
  expect(
    (
      await errorOf(svc.create({ kind: "chat", handle: "@OliyMatematikaTV", title: "Oliy" }))
    ).getStatus(),
  ).toBe(400);
  expect(
    (await errorOf(svc.create({ kind: "channel", handle: "a!", title: "Oliy" }))).getStatus(),
  ).toBe(400);
  expect(
    (
      await errorOf(svc.create({ kind: "channel", handle: "@OliyMatematikaTV", title: "a" }))
    ).getStatus(),
  ).toBe(400);
  expect(
    (
      await errorOf(svc.create({ kind: "channel", handle: "@OliyMatematikaTV", title: 5 }))
    ).getStatus(),
  ).toBe(400);
  const dup = new BrandService(fakeBrandRepo({ existing: { id: "old" } }));
  expect(
    (
      await errorOf(dup.create({ kind: "channel", handle: "@OliyMatematikaTV", title: "Oliy" }))
    ).getStatus(),
  ).toBe(409);
  expect(
    await svc.create({ kind: "channel", handle: "@OliyMatematikaTV", title: "Oliy  Matematika" }),
  ).toMatchObject({
    kind: "channel",
    handle: "oliymatematikatv",
    title: "Oliy Matematika",
  });
});

test("brand service: setActive maps a missing row to 404; verify uses active assets only", async () => {
  expect(
    (
      await errorOf(new BrandService(fakeBrandRepo({ count: 0 })).setActive("x", { active: true }))
    ).getStatus(),
  ).toBe(404);
  expect(
    (await errorOf(new BrandService(fakeBrandRepo()).setActive("x", { active: "no" }))).getStatus(),
  ).toBe(400);
  expect(await new BrandService(fakeBrandRepo()).setActive("x", { active: false })).toEqual({
    id: "x",
    active: false,
  });
  expect(await new BrandService(fakeBrandRepo()).verify("@OliyMatematikaTV")).toEqual({
    status: "official",
    kind: "channel",
    title: "Oliy",
  });
});

test("brand adapter: setActive returns the count; create passes the three fields", async () => {
  const p = fakePrisma({ brandCount: 0 });
  const repo = new PrismaBrandRepository(p);
  expect(await repo.setActive("x", true)).toBe(0);
  expect(p.log[0][1]).toEqual({ where: { id: "x" }, data: { active: true } });
  const created = await new PrismaBrandRepository(fakePrisma()).create({
    kind: "bot",
    handle: "bot1",
    title: "T",
  });
  expect(created).toMatchObject({
    id: "b1",
    kind: "bot",
    handle: "bot1",
    title: "T",
    active: true,
  });
});

// ───────── courses ─────────
function fakeCoursesRepo(over = {}) {
  const calls = [];
  const repo = {
    findCourseAccess: async () => over.course ?? null,
    listActiveWithLessonIds: async () => [],
    listActiveLessonIds: async () => over.progressCourses ?? [],
    findDetail: async () => null,
    findLessonWithTranslations: async () => over.lesson ?? null,
    findLessonNotDeleted: async () => over.lesson ?? null,
    findLessonAttempt: async () => over.attempt ?? null,
    upsertInProgress: async (u, l) => (
      calls.push(["upsert", u, l]),
      {
        id: "a1",
        userId: u,
        lessonId: l,
        status: "in_progress",
        progressPercent: 0,
        startedAt: new Date(0),
        finishedAt: null,
      }
    ),
    findLessonAttemptById: async () => over.byId ?? null,
    markLessonCompleted: async (id, at) => (
      calls.push(["complete", id, at]),
      {
        id,
        userId: "u1",
        lessonId: "l1",
        status: "completed",
        progressPercent: 100,
        startedAt: new Date(0),
        finishedAt: at,
      }
    ),
    completedLessonIdsInCourse: async () => over.done ?? [],
    completedLessonIdsIn: async () => over.done ?? [],
    findUserAccess: async () => over.user ?? null,
  };
  return { repo, calls };
}

test("courses domain: paywall rule for lessons and premium access by role", () => {
  expect(lessonRequiresPremium({ tier: "free" }, null)).toBe(false);
  expect(lessonRequiresPremium({ tier: "standart" }, null)).toBe(true);
  expect(
    lessonRequiresPremium({ tier: "free" }, { isPremium: true, isDemo: false, tier: "free" }),
  ).toBe(true);
  expect(
    lessonRequiresPremium({ tier: "free" }, { isPremium: true, isDemo: true, tier: "free" }),
  ).toBe(false);
  expect(
    lessonRequiresPremium({ tier: "free" }, { isPremium: false, isDemo: false, tier: "pro" }),
  ).toBe(true);
  expect(
    lessonRequiresPremium({ tier: "free" }, { isPremium: false, isDemo: false, tier: "demo" }),
  ).toBe(false);
  expect(hasPremiumAccess({ isPremium: false, role: "admin" })).toBe(true);
  expect(hasPremiumAccess({ isPremium: false, role: "superadmin" })).toBe(true);
  expect(hasPremiumAccess({ isPremium: true, role: "user" })).toBe(true);
  expect(hasPremiumAccess({ isPremium: false, role: "user" })).toBe(false);
  expect(hasPremiumAccess(null)).toBe(false);
});

test("courses service: getLesson and startAttempt apply the paywall before any attempt is written", async () => {
  const lesson = {
    id: "l1",
    courseId: "c1",
    tier: "free",
    order: 1,
    isDeleted: false,
    isActive: true,
    translations: [{ lang: "uz", title: "T", body: "B", stepsJson: null }],
  };
  const f = fakeCoursesRepo({
    lesson,
    course: { isPremium: true, isDemo: false, tier: "free" },
    user: { isPremium: false, role: "user" },
  });
  const svc = new CoursesService(f.repo);
  expect((await errorOf(svc.getLesson("u1", "l1", "uz"))).getStatus()).toBe(403);
  expect((await errorOf(svc.startAttempt("u1", "l1"))).getStatus()).toBe(403);
  expect(f.calls).toHaveLength(0);
  const paid = fakeCoursesRepo({
    lesson,
    course: { isPremium: true, isDemo: false, tier: "free" },
    user: { isPremium: true, role: "user" },
  });
  expect((await new CoursesService(paid.repo).getLesson("u1", "l1", "uz")).body).toBe("B");
  expect(await new CoursesService(paid.repo).startAttempt("u1", "l1")).toMatchObject({
    attemptId: "a1",
    status: "in_progress",
  });
});

test("courses service: complete keeps finishedAt on a completed attempt and refuses other users", async () => {
  const done = {
    id: "a1",
    userId: "u1",
    lessonId: "l1",
    status: "completed",
    progressPercent: 100,
    startedAt: new Date(0),
    finishedAt: new Date(5),
  };
  const f = fakeCoursesRepo({ byId: done });
  const res = await new CoursesService(f.repo).complete("u1", "a1");
  expect(res.finishedAt).toEqual(new Date(5));
  expect(f.calls).toHaveLength(0);
  const other = fakeCoursesRepo({ byId: done });
  expect((await errorOf(new CoursesService(other.repo).complete("u2", "a1"))).getStatus()).toBe(
    403,
  );
  const open = fakeCoursesRepo({ byId: { ...done, status: "in_progress", finishedAt: null } });
  await new CoursesService(open.repo).complete("u1", "a1");
  expect(open.calls[0][0]).toBe("complete");
});

test("courses service: myProgress computes totals and percentage from the completed ids", async () => {
  const f = fakeCoursesRepo({
    progressCourses: [
      { id: "c1", lessons: [{ id: "l1" }, { id: "l2" }] },
      { id: "c2", lessons: [] },
    ],
    done: ["l1"],
  });
  expect(await new CoursesService(f.repo).myProgress("u1")).toEqual([
    { courseId: "c1", total: 2, completed: 1, percentage: 50 },
    { courseId: "c2", total: 0, completed: 0, percentage: 0 },
  ]);
});

test("courses adapter: upsertInProgress is one upsert on the (userId, lessonId) key", async () => {
  const log = [];
  const prisma = {
    lessonAttempt: {
      upsert: async (a) => (log.push(a), { id: "a1" }),
    },
  };
  const row = await new PrismaCoursesRepository(prisma).upsertInProgress("u1", "l1");
  expect(row).toEqual({ id: "a1" });
  expect(log[0]).toEqual({
    where: { userId_lessonId: { userId: "u1", lessonId: "l1" } },
    create: { userId: "u1", lessonId: "l1", status: "in_progress", progressPercent: 0 },
    update: {},
  });
});
