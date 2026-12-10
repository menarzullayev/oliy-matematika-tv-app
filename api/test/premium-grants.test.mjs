/**
 * Paid access is written by an approval, by a referral reward and by the hourly expiry job. These tests run the real
 * services on a real database and let one of them in between any two queries of another one.
 */
import { test, beforeAll, beforeEach, afterAll } from "vitest";
import assert from "node:assert";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "../prisma/client-options.cjs";
import { PaymentAdminService } from "../dist/payment/application/payment-admin.service.js";
import { PaymentService } from "../dist/payment/application/payment.service.js";
import { PrismaPaymentRepository } from "../dist/payment/infrastructure/prisma-payment.repository.js";
import { UserService } from "../dist/user/application/user.service.js";
import { PrismaUserRepository } from "../dist/user/infrastructure/prisma-user.repository.js";
import {
  RedisAvatarCache,
  TelegramAvatarSource,
} from "../dist/user/infrastructure/user-telegram.adapters.js";
import { SEED_DB, prerequisitesMissing, sleep } from "./_harness.mjs";

const DAY = 86_400_000;
const REFERRER_DAYS = 3; // REFERRAL_REWARD_DAYS default
let dir, db;
let seq = 0;

beforeAll(() => {
  prerequisitesMissing();
  dir = mkdtempSync(join(tmpdir(), "grants-"));
  copyFileSync(SEED_DB, join(dir, "t.db"));
  db = new PrismaClient(prismaOptions("file:" + join(dir, "t.db").replace(/\\/g, "/")));
});
afterAll(async () => {
  await db?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => db.subscription.deleteMany({}));

// ── the three writers ──
const review = (client, request, status = "approved") =>
  new PaymentAdminService(new PrismaPaymentRepository(client), {}).review(request.id, "admin", {
    status,
  });
const claim = (client, referred, referrer) =>
  new UserService(
    new PrismaUserRepository(client),
    new RedisAvatarCache(null),
    new TelegramAvatarSource(),
  ).claim(referred.id, `ref_${referrer.id}`);
const expiryJob = (client) =>
  new PaymentService(new PrismaPaymentRepository(client), {}, {}, {}).reconcileExpiredPremium();

// ── data ──
const newUser = (over = {}) =>
  db.user.create({ data: { telegramId: `grant-${seq++}`, fullName: "T", ...over } });
const newRequest = (user) =>
  db.paymentRequest.create({ data: { userId: user.id, tier: "standart", amount: 1000 } });
const newSub = (user, days) =>
  db.subscription.create({
    data: { userId: user.id, tier: "standart", expiresAt: new Date(Date.now() + days * DAY) },
  });
/** Flag, and the days left of every active subscription row. */
const access = async (user) => ({
  isPremium: (await db.user.findUniqueOrThrow({ where: { id: user.id } })).isPremium,
  days: (await db.subscription.findMany({ where: { userId: user.id, status: "active" } })).map(
    (s) => Math.round((s.expiresAt - Date.now()) / DAY),
  ),
});

/** The client with `after(n, operation)` awaited after its n-th query, inside transactions too. */
const observed = (after) => {
  let n = 0;
  return db.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const result = await query(args);
          await after(++n, `${model}.${operation}`);
          return result;
        },
      },
    },
  });
};

/**
 * Runs `scenario` once for every query of its slow side: the slow side stops after its k-th query, the fast side runs
 * to its end (or until it has to wait for the slow side), then the slow side goes on.
 * `scenario` returns { slow(client), fast(client), check(results, k) } over fresh data.
 */
async function atEveryStep(scenario) {
  for (let k = 1; ; k++) {
    const { slow, fast, check } = await scenario();
    let other;
    const client = observed(async (n) => {
      if (n !== k) return;
      other = Promise.allSettled([fast(db)]);
      await Promise.race([other, sleep(150)]);
    });
    const [first] = await Promise.allSettled([slow(client)]);
    if (!other) {
      assert.ok(k > 2, "the slow side made too few queries to test anything");
      return;
    }
    await check([first, (await other)[0]], k);
  }
}
const ok = (r) => assert.equal(r.status, "fulfilled", String(r.reason));

test("a failed approval changes nothing and can be repeated", async () => {
  for (const broken of ["Subscription", "User"]) {
    const user = await newUser();
    const request = await newRequest(user);
    const client = observed((_, op) => {
      if (op.startsWith(`${broken}.`) && /update|create/.test(op)) throw new Error("db error");
    });
    await assert.rejects(review(client, request), /db error/);
    const row = await db.paymentRequest.findUniqueOrThrow({ where: { id: request.id } });
    assert.equal(row.status, "pending", `${broken} write failed`);
    assert.deepEqual(await access(user), { isPremium: false, days: [] });

    await review(db, request);
    assert.deepEqual(await access(user), { isPremium: true, days: [30] });
  }
});

test("two approvals for one user add up", async () => {
  for (const left of [10, 0]) {
    await atEveryStep(async () => {
      const user = await newUser();
      if (left) await newSub(user, left);
      const [a, b] = [await newRequest(user), await newRequest(user)];
      return {
        slow: (c) => review(c, a),
        fast: (c) => review(c, b),
        check: async (results, k) => {
          results.forEach(ok);
          assert.deepEqual(
            await access(user),
            { isPremium: true, days: [left + 60] },
            `${left} days left, second approval after query ${k}`,
          );
        },
      };
    });
  }
});

test("one request is decided once", async () => {
  for (const second of ["approved", "rejected"]) {
    await atEveryStep(async () => {
      const user = await newUser();
      const request = await newRequest(user);
      return {
        slow: (c) => review(c, request),
        fast: (c) => review(c, request, second),
        check: async (results, k) => {
          const done = results.filter((r) => r.status === "fulfilled");
          assert.equal(done.length, 1, `decided ${done.length} times, query ${k}`);
          assert.equal(results.find((r) => r.status === "rejected").reason.status, 400);
          const approved = done[0].value.status === "approved";
          assert.deepEqual(await access(user), { isPremium: approved, days: approved ? [30] : [] });
        },
      };
    });
  }
});

test("an approval and a referral reward for one user add up", async () => {
  for (const slowSide of ["claim", "review"]) {
    await atEveryStep(async () => {
      const [user, friend] = [await newUser(), await newUser()];
      await newSub(user, 10);
      const request = await newRequest(user);
      const sides = [(c) => claim(c, friend, user), (c) => review(c, request)];
      const [slow, fast] = slowSide === "claim" ? sides : sides.reverse();
      return {
        slow,
        fast,
        check: async (results, k) => {
          results.forEach(ok);
          assert.deepEqual(
            await access(user),
            { isPremium: true, days: [40 + REFERRER_DAYS] },
            `slow ${slowSide}, query ${k}`,
          );
        },
      };
    });
  }
});

test("five friends at once give five rewards; one friend gives one", async () => {
  const user = await newUser();
  const friends = await Promise.all([1, 2, 3, 4, 5].map(() => newUser()));
  await Promise.all(friends.map((f) => claim(db, f, user)));
  assert.deepEqual(await access(user), { isPremium: true, days: [5 * REFERRER_DAYS] });

  const [popular, friend] = [await newUser(), await newUser()];
  const answers = await Promise.all([1, 2, 3].map(() => claim(db, friend, popular)));
  assert.deepEqual(answers.map((a) => a.claimed).sort(), [false, false, true]);
  assert.equal(answers.find((a) => !a.claimed).reason, "already_referred");
  assert.deepEqual((await access(popular)).days, [REFERRER_DAYS]);
});

test("a failed referral reward leaves no referral and can be claimed again", async () => {
  // the 1st subscription write is the referrer's reward, the 2nd one is the friend's
  for (const failing of [1, 2]) {
    const [user, friend] = [await newUser(), await newUser()];
    let writes = 0;
    const client = observed((_, op) => {
      if (op === "Subscription.create" && ++writes === failing) throw new Error("db error");
    });
    await assert.rejects(claim(client, friend, user), /db error/);
    assert.equal(await db.referral.count({ where: { referredId: friend.id } }), 0);
    assert.deepEqual(await access(user), { isPremium: false, days: [] });

    assert.equal((await claim(db, friend, user)).claimed, true);
    assert.deepEqual(await access(user), { isPremium: true, days: [REFERRER_DAYS] });
    assert.deepEqual(await access(friend), { isPremium: true, days: [1] });
  }
});

test("the expiry job keeps the access of a user who is approved while it runs", async () => {
  await atEveryStep(async () => {
    const user = await newUser({ isPremium: true });
    await newSub(user, -1);
    const request = await newRequest(user);
    return {
      slow: expiryJob,
      fast: (c) => review(c, request),
      check: async (results, k) => {
        results.forEach(ok);
        assert.deepEqual(await access(user), { isPremium: true, days: [30] }, `query ${k}`);
      },
    };
  });
});

test("the expiry job does not end a subscription that was extended after the job selected it", async () => {
  const user = await newUser({ isPremium: true });
  const sub = await newSub(user, -1);
  const client = observed(async (n) => {
    if (n !== 1) return;
    await db.subscription.update({
      where: { id: sub.id },
      data: { expiresAt: new Date(Date.now() + 30 * DAY) },
    });
  });
  await expiryJob(client);
  assert.deepEqual(await access(user), { isPremium: true, days: [30] });
});

test("the expiry job ends what is over and nothing else", async () => {
  const [over, live, endless] = await Promise.all(
    [1, 2, 3].map(() => newUser({ isPremium: true })),
  );
  await newSub(over, -1);
  await newSub(over, -2);
  await newSub(live, -1);
  await newSub(live, 5);
  await newSub(endless, -1);
  await db.subscription.create({ data: { userId: endless.id, expiresAt: null } });

  assert.deepEqual(await expiryJob(db), { expiredSubs: 4, clearedUsers: 1 });
  assert.deepEqual(await access(over), { isPremium: false, days: [] });
  assert.deepEqual(await access(live), { isPremium: true, days: [5] });
  assert.equal((await access(endless)).isPremium, true);
  assert.deepEqual(await expiryJob(db), { expiredSubs: 0, clearedUsers: 0 });
});
