/**
 * Characterization of bindReferral and maybeGrantReferralOnFirstSolve before their database port.
 * The DB-backed tests cover the normal outcomes; this file drives the two race paths and the referrer monthly cap
 * with a fake Prisma client (the same fake runs against the pre-move and the ported code).
 */
import { test } from "vitest";
import assert from "node:assert";
import { bindReferral, maybeGrantReferralOnFirstSolve } from "../dist/ai/ai-referral.js";

const NOW = new Date("2026-12-11T06:00:00Z");
const DAY = 86_400_000;

/** A fake client. `o` holds the canned answers for each delegate call. */
const fakeClient = (o = {}) => {
  const log = [];
  const rec = (name, args) => log.push({ name, args });
  const client = {
    log,
    user: {
      findUnique: async ({ where, select }) => {
        rec("user.findUnique", { where, select });
        if (where.telegramId !== undefined) return o.refereeByTg ?? null;
        if (where.id === o.referrerId) return o.referrer ?? null;
        return o.byId?.[where.id] ?? null;
      },
    },
    aiReferral: {
      findFirst: async (args) => (rec("aiReferral.findFirst", args), o.bound ?? null),
      count: async (args) => (rec("aiReferral.count", args), o.dailyBinds ?? 0),
      create: async (args) => {
        rec("aiReferral.create", args);
        if (o.createError) throw o.createError;
        return { id: "ref-new" };
      },
      findUnique: async (args) => (rec("aiReferral.findUnique", args), o.referral ?? null),
      updateMany: async (args) => (rec("aiReferral.updateMany", args), { count: o.casCount ?? 1 }),
    },
    aiJob: {
      count: async (args) => (rec("aiJob.count", args), o.solvedCount ?? 0),
      findUnique: async (args) => (rec("aiJob.findUnique", args), o.job ?? null),
    },
    aiBonusAttempt: {
      aggregate: async (args) => (
        rec("aiBonusAttempt.aggregate", args),
        {
          _sum: { amount: o.earnedThisMonth ?? null },
        }
      ),
      create: async (args) => (rec("aiBonusAttempt.create", args), args.data),
    },
  };
  client.$transaction = async (fn) => fn(client);
  return client;
};

test("bindReferral: a concurrent bind that wins the insert -> already_bound (not a crash)", async () => {
  const c = fakeClient({
    refereeByTg: { id: "b" },
    referrer: { id: "a", telegramId: "111", isBlocked: false },
    referrerId: "a",
    createError: new Error("unique"),
  });
  const r = await bindReferral(c, "222", "a", NOW);
  assert.deepEqual(r, { ok: false, reason: "already_bound" });
});

test("bindReferral: created -> ok with the new referral id and the bind fields", async () => {
  const c = fakeClient({
    refereeByTg: { id: "b" },
    referrer: { id: "a", telegramId: "111", isBlocked: false },
    referrerId: "a",
  });
  const r = await bindReferral(c, "222", "a", NOW);
  assert.deepEqual(r, { ok: true, referralId: "ref-new" });
  const create = c.log.find((e) => e.name === "aiReferral.create").args;
  assert.deepEqual(create.data, {
    referrerId: "a",
    refereeId: "b",
    refereeTelegramId: "222",
    boundAt: NOW,
  });
});

test("bindReferral: the referrer's daily bind cap (30) is checked before the insert", async () => {
  const c = fakeClient({
    refereeByTg: { id: "b" },
    referrer: { id: "a", telegramId: "111", isBlocked: false },
    referrerId: "a",
    dailyBinds: 30,
  });
  assert.deepEqual(await bindReferral(c, "222", "a", NOW), { ok: false, reason: "daily_cap" });
  assert.equal(
    c.log.some((e) => e.name === "aiReferral.create"),
    false,
  );
});

const grantClient = (over = {}) =>
  fakeClient({
    job: { userId: "b", kind: "image_solve", status: "done" },
    referral: { id: "ref-1", referrerId: "a", refereeId: "b", grantedAt: null },
    byId: { a: { telegramId: "111" }, b: { telegramId: "222" } },
    earnedThisMonth: 0,
    ...over,
  });

test("grant: the referee and the referrer each get a bonus row; both with expiry 30 days out", async () => {
  const c = grantClient();
  const g = await maybeGrantReferralOnFirstSolve(c, "job-1", NOW);
  assert.deepEqual(g, {
    granted: true,
    referrerTelegramId: "111",
    refereeTelegramId: "222",
    referrerAmount: 2,
    refereeAmount: 2,
    capped: false,
  });
  const creates = c.log.filter((e) => e.name === "aiBonusAttempt.create").map((e) => e.args.data);
  assert.equal(creates.length, 2);
  assert.equal(creates[0].userId, "b");
  assert.equal(creates[0].source, "referral_referee");
  assert.equal(creates[1].userId, "a");
  assert.equal(creates[1].source, "referral_referrer");
  for (const d of creates) assert.equal(d.expiresAt.getTime(), NOW.getTime() + 30 * DAY);
});

test("grant: the referrer's monthly cap (20) limits what the referrer gets; capped is reported", async () => {
  const c = grantClient({ earnedThisMonth: 19 });
  const g = await maybeGrantReferralOnFirstSolve(c, "job-1", NOW);
  assert.equal(g.referrerAmount, 1);
  assert.equal(g.capped, true);
  const creates = c.log.filter((e) => e.name === "aiBonusAttempt.create").map((e) => e.args.data);
  assert.equal(creates[1].amount, 1);
});

test("grant: the referrer at the cap gets nothing; only the referee bonus is written", async () => {
  const c = grantClient({ earnedThisMonth: 20 });
  const g = await maybeGrantReferralOnFirstSolve(c, "job-1", NOW);
  assert.equal(g.referrerAmount, 0);
  assert.equal(g.capped, true);
  const creates = c.log.filter((e) => e.name === "aiBonusAttempt.create");
  assert.equal(creates.length, 1);
  assert.equal(creates[0].args.data.userId, "b");
});

test("grant: the compare-and-set loses a race -> already_granted, no bonus row", async () => {
  const c = grantClient({ casCount: 0 });
  assert.deepEqual(await maybeGrantReferralOnFirstSolve(c, "job-1", NOW), {
    granted: false,
    reason: "already_granted",
  });
  assert.equal(
    c.log.some((e) => e.name === "aiBonusAttempt.create"),
    false,
  );
});

test("grant: the compare-and-set is guarded by grantedAt null and the referral id", async () => {
  const c = grantClient();
  await maybeGrantReferralOnFirstSolve(c, "job-1", NOW);
  const cas = c.log.find((e) => e.name === "aiReferral.updateMany").args;
  assert.deepEqual(cas, { where: { id: "ref-1", grantedAt: null }, data: { grantedAt: NOW } });
});
