/**
 * L2-2 in-process unit tests (rasch, certificates): services over fake ports, Prisma adapters over a fake PrismaService.
 * In-process, so coverage measures them.
 */
import { expect, test } from "vitest";
import { RaschService } from "../src/rasch/application/rasch.service.ts";
import { PrismaRaschRepository } from "../src/rasch/infrastructure/prisma-rasch.repository.ts";
import { CertificatesService } from "../src/certificates/application/certificates.service.ts";
import { PrismaCertificatesRepository } from "../src/certificates/infrastructure/prisma-certificates.repository.ts";

async function errorOf(p) {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected a rejection");
}

// ───────── rasch ─────────
function fakeRaschRepo(over = {}) {
  return {
    findAttemptForScoring: async () => over.attempt ?? null,
    countByQuestion: async (input) => {
      over.seen = input;
      return over.counts ?? { totals: [], corrects: [] };
    },
  };
}

test("rasch service: not owner and unknown attempt are 403; not completed is 400", async () => {
  const other = { id: "a", userId: "u2", status: "completed", kind: "test", answers: [] };
  expect(
    (
      await errorOf(new RaschService(fakeRaschRepo({ attempt: other })).forAttempt("u1", "a"))
    ).getStatus(),
  ).toBe(403);
  expect((await errorOf(new RaschService(fakeRaschRepo()).forAttempt("u1", "a"))).getStatus()).toBe(
    403,
  );
  const open = { id: "a", userId: "u1", status: "in_progress", kind: "test", answers: [] };
  expect(
    (
      await errorOf(new RaschService(fakeRaschRepo({ attempt: open })).forAttempt("u1", "a"))
    ).getStatus(),
  ).toBe(400);
});

test("rasch service: empty attempt gives zero fallback and passes the practice kinds to the port", async () => {
  const empty = { id: "a", userId: "u1", status: "completed", kind: "test", answers: [] };
  const opts = { attempt: empty };
  const res = await new RaschService(fakeRaschRepo(opts)).forAttempt("u1", "a");
  expect([res.totalItems, res.fallbackPercentage, res.reliable]).toEqual([0, 0, false]);
  expect(opts.seen).toBeUndefined(); // no counts are read when there are no answers
});

test("rasch service: counts are read for the attempt's questions with the practice kinds excluded", async () => {
  const attempt = {
    id: "a",
    userId: "u1",
    status: "completed",
    kind: "test",
    answers: [
      { questionId: "q1", isCorrect: true },
      { questionId: "q2", isCorrect: false },
    ],
  };
  const opts = {
    attempt,
    counts: {
      totals: [{ questionId: "q1", count: 3 }],
      corrects: [{ questionId: "q1", count: 2 }],
    },
  };
  const res = await new RaschService(fakeRaschRepo(opts)).forAttempt("u1", "a");
  expect(opts.seen.questionIds).toEqual(["q1", "q2"]);
  expect(opts.seen.excludedKinds).toEqual(["practice", "mistakes", "review"]);
  expect(res.fallbackPercentage).toBe(50);
  expect(res.totalItems).toBe(2);
});

test("rasch adapter: groupBy is called twice with the completed-attempt filter and the excluded kinds", async () => {
  const log = [];
  const prisma = {
    answerLog: {
      groupBy: async (a) => (
        log.push(a),
        a.where.isCorrect
          ? [{ questionId: "q1", _count: { _all: 1 } }]
          : [{ questionId: "q1", _count: { _all: 4 } }]
      ),
    },
  };
  const out = await new PrismaRaschRepository(prisma).countByQuestion({
    questionIds: ["q1"],
    excludedKinds: ["practice"],
  });
  expect(out).toEqual({
    totals: [{ questionId: "q1", count: 4 }],
    corrects: [{ questionId: "q1", count: 1 }],
  });
  expect(log[0].where).toEqual({
    questionId: { in: ["q1"] },
    attempt: { status: "completed", kind: { notIn: ["practice"] } },
  });
  expect(log[1].where.isCorrect).toBe(true);
});

// ───────── certificates ─────────
function fakeCertRepo(over = {}) {
  const calls = [];
  const repo = {
    codeExists: async () => over.codeExists ?? false,
    findActiveByAttempt: async () => over.dup ?? null,
    create: async (i) => (
      calls.push(["create", i]),
      { id: "c1", issuedAt: new Date(0), storageKey: null, isDeleted: false, ...i }
    ),
    setStorageKey: async (id, key) => (
      calls.push(["key", id, key]),
      {
        id,
        code: "MP-22222222",
        title: "T",
        issuedAt: new Date(0),
        storageKey: key,
        attemptId: null,
      }
    ),
    listMineWithHolder: async () => [],
    findActiveById: async () => over.cert ?? null,
    findActiveByCodeWithHolder: async () => over.holderCert ?? null,
    findActiveByCode: async () => over.codeCert ?? null,
    findUserById: async () => ({ id: "u1", fullName: "Ali" }),
    findAttemptForIssue: async () => over.attempt ?? null,
    findScoresByIds: async () => [],
    findAttemptPercentage: async () => ({ percentage: 80 }),
  };
  return { repo, calls };
}
const pdf = {
  render: async () => Buffer.from("%PDF"),
  qrDataUrl: async () => "data:image/png;base64,AAA",
  qrPng: async () => Buffer.from([1, 2]),
};
const files = { put: async (k, b, m) => ({ k, b, m }), getStream: async () => null };

test("certificates service: issue refuses another user's attempt, unfinished, practice and below pass", async () => {
  const base = {
    id: "a",
    userId: "u1",
    status: "completed",
    kind: "test",
    percentage: 80,
    test: { translations: [{ lang: "uz", title: "Algebra" }] },
  };
  const svc = (attempt) => new CertificatesService(fakeCertRepo({ attempt }).repo, pdf, files);
  expect(
    (await errorOf(svc({ ...base, userId: "u2" }).issue("u1", { attemptId: "a" }))).getStatus(),
  ).toBe(403);
  expect(
    (
      await errorOf(svc({ ...base, status: "in_progress" }).issue("u1", { attemptId: "a" }))
    ).getStatus(),
  ).toBe(400);
  expect(
    (await errorOf(svc({ ...base, kind: "practice" }).issue("u1", { attemptId: "a" }))).getStatus(),
  ).toBe(400);
  expect(
    (await errorOf(svc({ ...base, percentage: 40 }).issue("u1", { attemptId: "a" }))).getStatus(),
  ).toBe(400);
});

test("certificates service: issue creates the row, renders, stores and returns the DTO", async () => {
  const f = fakeCertRepo({
    attempt: {
      id: "a",
      userId: "u1",
      status: "completed",
      kind: "test",
      percentage: 80,
      test: { translations: [{ lang: "uz", title: "Algebra" }] },
    },
  });
  const out = await new CertificatesService(f.repo, pdf, files).issue("u1", { attemptId: "a" });
  expect(f.calls[0][1]).toMatchObject({
    userId: "u1",
    attemptId: "a",
    title: "Algebra — sertifikat",
  });
  expect(f.calls[1][0]).toBe("key");
  expect(out).toMatchObject({
    holder: "Ali",
    score: 80,
    hasPdf: true,
    verifyPath: "/certificates/MP-22222222/verify",
  });
});

test("certificates service: issue returns the existing certificate for the same attempt", async () => {
  const dup = {
    id: "old",
    userId: "u1",
    attemptId: "a",
    code: "MP-22222222",
    title: "T",
    issuedAt: new Date(0),
    storageKey: "k",
    isDeleted: false,
  };
  const f = fakeCertRepo({
    attempt: {
      id: "a",
      userId: "u1",
      status: "completed",
      kind: "test",
      percentage: 80,
      test: null,
    },
    dup,
  });
  const out = await new CertificatesService(f.repo, pdf, files).issue("u1", { attemptId: "a" });
  expect(out.id).toBe("old");
  expect(f.calls).toHaveLength(0);
});

test("certificates service: streamPdf refuses other users and missing PDFs", async () => {
  const res = { setHeader: () => undefined, end: () => undefined };
  const cert = { id: "c1", userId: "u1", code: "MP-22222222", storageKey: null };
  expect(
    (
      await errorOf(
        new CertificatesService(fakeCertRepo({ cert }).repo, pdf, files).streamPdf("u2", "c1", res),
      )
    ).getStatus(),
  ).toBe(403);
  expect(
    (
      await errorOf(
        new CertificatesService(fakeCertRepo({ cert }).repo, pdf, files).streamPdf("u1", "c1", res),
      )
    ).getStatus(),
  ).toBe(404);
});

test("certificates service: verify answers invalid for a bad format and for an unknown code; qrPng returns null for unknown", async () => {
  const svc = new CertificatesService(fakeCertRepo().repo, pdf, files);
  expect(await svc.verify("abc")).toEqual({ valid: false, code: "abc" });
  expect(await svc.verify("MP-22222222")).toEqual({ valid: false, code: "MP-22222222" });
  expect(await svc.qrPng("abc")).toBeNull();
  expect(await svc.qrPng("MP-22222222")).toBeNull();
});

test("certificates adapter: codeExists is a findUnique on the code; findActiveByAttempt filters deleted rows", async () => {
  const log = [];
  const prisma = {
    certificate: {
      findUnique: async (a) => (log.push(["findUnique", a]), null),
      findFirst: async (a) => (log.push(["findFirst", a]), null),
    },
  };
  const repo = new PrismaCertificatesRepository(prisma);
  expect(await repo.codeExists("MP-22222222")).toBe(false);
  await repo.findActiveByAttempt("a1");
  expect(log[0]).toEqual(["findUnique", { where: { code: "MP-22222222" } }]);
  expect(log[1]).toEqual(["findFirst", { where: { attemptId: "a1", isDeleted: false } }]);
});
