/**
 * Library unit tests, in-process so coverage measures them (the e2e suites run the API in a child process).
 * Domain rules, the service over a fake port, and the Prisma adapter over a fake Prisma client.
 */
import { expect, test } from "vitest";
import { DAILY_SUGGEST_LIMIT, likeSafe, validateProblem } from "../src/library/domain/problem.ts";
import { LibraryService } from "../src/library/application/library.service.ts";
import { PrismaLibraryRepository } from "../src/library/infrastructure/prisma-library.repository.ts";

const good = {
  topic: "Algebra",
  statement: "x^2 - 5x + 6 = 0 tenglamani yeching",
  steps: ["D = 1", "x = 2"],
  finalAnswer: "2",
};
const DAY = 86_400_000;

async function errorOf(p) {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected a rejection");
}

test("domain: a valid problem is cleaned; each invalid field gets its message", () => {
  expect(validateProblem({ ...good, topic: "Alg\u0007ebra" })).toMatchObject({
    topic: "Algebra",
    steps: ["D = 1", "x = 2"],
  });
  expect(validateProblem({ ...good, topic: 5 })).toBe("topic, statement, finalAnswer: matn kerak");
  expect(validateProblem({ ...good, topic: "A" })).toBe("topic: 2..60 belgi");
  expect(validateProblem({ ...good, statement: "short" })).toBe("statement: 10..2000 belgi");
  expect(validateProblem({ ...good, finalAnswer: "" })).toBe("finalAnswer: 1..500 belgi");
  expect(validateProblem({ ...good, steps: "a" })).toBe("steps: matn massivi");
  expect(validateProblem({ ...good, steps: ["a", 1] })).toBe("steps: matn massivi");
  expect(validateProblem({ ...good, steps: ["bitta"] })).toBe(
    "steps: 2..40 qadam (faqat javob qabul qilinmaydi)",
  );
  expect(validateProblem({ ...good, steps: Array(41).fill("qadam") })).toBe(
    "steps: 2..40 qadam (faqat javob qabul qilinmaydi)",
  );
});

test("domain: likeSafe cleans and caps the search needle at 80 characters", () => {
  expect(likeSafe("a\u0007b")).toBe("ab");
  expect(likeSafe("x".repeat(200))).toHaveLength(80);
});

function fakeRepo(over = {}) {
  const calls = [];
  const repo = {
    suggestIfAllowed: async (input) => {
      calls.push(input);
      return over.suggest ?? { id: "p1", status: "pending" };
    },
    searchApproved: async (s) => {
      calls.push(s);
      return [];
    },
    listByStatus: async (st) => {
      calls.push(st);
      return [{ id: "x" }];
    },
    markReviewed: async () => over.review ?? "ok",
  };
  return { repo, calls };
}

test("service: suggest passes the window and limit, returns id and status", async () => {
  const { repo, calls } = fakeRepo();
  const svc = new LibraryService(repo);
  const now = new Date("2026-01-02T00:00:00Z");
  expect(await svc.suggest("u1", good, now)).toEqual({ id: "p1", status: "pending" });
  expect(calls[0].since.getTime()).toBe(now.getTime() - DAY);
  expect(calls[0].limit).toBe(DAILY_SUGGEST_LIMIT);
  expect(calls[0].userId).toBe("u1");
  expect(typeof calls[0].dedupeKey).toBe("string");
});

test("service: suggest maps limit to 429, duplicate to 409, bad body to 400", async () => {
  const limited = new LibraryService(fakeRepo({ suggest: "limit" }).repo);
  expect((await errorOf(limited.suggest("u1", good))).getStatus()).toBe(429);
  const dup = new LibraryService(fakeRepo({ suggest: "dup" }).repo);
  expect((await errorOf(dup.suggest("u1", good))).getStatus()).toBe(409);
  const bad = new LibraryService(fakeRepo().repo);
  expect((await errorOf(bad.suggest("u1", { topic: "A" }))).getStatus()).toBe(400);
});

test("service: search clamps the page and cleans the topic; no filters give an empty where", async () => {
  const { repo, calls } = fakeRepo();
  const svc = new LibraryService(repo);
  await svc.search("  %x ", "Alg\u0007ebra", 500);
  expect(calls[0]).toEqual({ topic: "Algebra", needle: "%x", page: 100 });
  await svc.search(undefined, "", "abc");
  expect(calls[1]).toEqual({ topic: undefined, needle: "", page: 1 });
});

test("service: adminList passes the status; review maps ok, missing and reviewed", async () => {
  const { repo, calls } = fakeRepo();
  const svc = new LibraryService(repo);
  expect(await svc.adminList("pending")).toEqual([{ id: "x" }]);
  expect(calls[0]).toBe("pending");
  expect(await svc.review("admin", "id1", { status: "approved" })).toEqual({
    id: "id1",
    status: "approved",
  });
  const missing = new LibraryService(fakeRepo({ review: "missing" }).repo);
  expect((await errorOf(missing.review("a", "id1", { status: "approved" }))).getStatus()).toBe(404);
  const reviewed = new LibraryService(fakeRepo({ review: "reviewed" }).repo);
  expect((await errorOf(reviewed.review("a", "id1", { status: "rejected" }))).getStatus()).toBe(
    400,
  );
  const invalid = new LibraryService(fakeRepo().repo);
  expect((await errorOf(invalid.review("a", "id1", { status: "pending" }))).getStatus()).toBe(400);
});

function fakePrisma({ count = 0, existing = null, exists = null, rows = [], updated = 0 } = {}) {
  const log = [];
  const libraryProblem = {
    count: async () => count,
    findUnique: async (a) => (a.where.dedupeKey !== undefined ? existing : exists),
    create: async (a) => {
      log.push(a.data);
      return { id: "n1", status: "pending" };
    },
    findMany: async (a) => {
      log.push(a);
      return rows;
    },
    updateMany: async (a) => {
      log.push(a);
      return { count: updated };
    },
  };
  const prisma = { libraryProblem, $transaction: async (fn) => fn(prisma) };
  return { prisma, log };
}

const input = (over = {}) => ({
  problem: good,
  dedupeKey: "k1",
  userId: "u1",
  since: new Date(0),
  limit: 10,
  ...over,
});

test("adapter: suggestIfAllowed returns limit, dup, or the created row with JSON steps", async () => {
  expect(
    await new PrismaLibraryRepository(fakePrisma({ count: 10 }).prisma).suggestIfAllowed(input()),
  ).toBe("limit");
  expect(
    await new PrismaLibraryRepository(
      fakePrisma({ existing: { id: "d" } }).prisma,
    ).suggestIfAllowed(input()),
  ).toBe("dup");
  const { prisma, log } = fakePrisma();
  expect(await new PrismaLibraryRepository(prisma).suggestIfAllowed(input())).toEqual({
    id: "n1",
    status: "pending",
  });
  expect(log[0]).toMatchObject({
    dedupeKey: "k1",
    suggestedBy: "u1",
    steps: JSON.stringify(good.steps),
  });
});

const row = (statement) => ({
  id: "r1",
  topic: "Algebra",
  statement,
  steps: '["a","b"]',
  finalAnswer: "2",
  createdAt: new Date(0),
});

test("adapter: searchApproved parses steps; needle uses contains; no needle has no OR", async () => {
  const withNeedle = fakePrisma({ rows: [row("x^2")] });
  const out = await new PrismaLibraryRepository(withNeedle.prisma).searchApproved({
    topic: "Algebra",
    needle: "x",
    page: 2,
  });
  expect(out[0].steps).toEqual(["a", "b"]);
  expect(withNeedle.log[0].where.OR).toBeDefined();
  expect(withNeedle.log[0].skip).toBe(20);

  const plain = fakePrisma({ rows: [row("x^2")] });
  await new PrismaLibraryRepository(plain.prisma).searchApproved({ needle: "", page: 1 });
  expect(plain.log[0].where).toEqual({ status: "approved" });
});

test("adapter: a wildcard needle is matched literally in JS over the candidate set", async () => {
  const { prisma, log } = fakePrisma({ rows: [row("100% aniq"), row("boshqa")] });
  const out = await new PrismaLibraryRepository(prisma).searchApproved({
    topic: undefined,
    needle: "%",
    page: 1,
  });
  expect(out.map((r) => r.id)).toEqual(["r1"]);
  expect(log[0].take).toBe(2000);
});

test("adapter: listByStatus filters when given and returns all rows when not", async () => {
  const withStatus = fakePrisma({ rows: [{ id: "a" }] });
  expect(await new PrismaLibraryRepository(withStatus.prisma).listByStatus("pending")).toEqual([
    { id: "a" },
  ]);
  expect(withStatus.log[0].where).toEqual({ status: "pending" });
  const plainList = fakePrisma({ rows: [] });
  await new PrismaLibraryRepository(plainList.prisma).listByStatus();
  expect(plainList.log[0].where).toBeUndefined();
});

test("adapter: markReviewed returns ok, reviewed or missing", async () => {
  expect(
    await new PrismaLibraryRepository(fakePrisma({ updated: 1 }).prisma).markReviewed(
      "r1",
      "approved",
      "a",
    ),
  ).toBe("ok");
  expect(
    await new PrismaLibraryRepository(fakePrisma({ exists: row("x") }).prisma).markReviewed(
      "r1",
      "approved",
      "a",
    ),
  ).toBe("reviewed");
  expect(
    await new PrismaLibraryRepository(fakePrisma().prisma).markReviewed("r1", "approved", "a"),
  ).toBe("missing");
});
