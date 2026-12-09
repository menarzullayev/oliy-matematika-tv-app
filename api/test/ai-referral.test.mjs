/** [workstream F] referral bind/grant + bonus attempts (cap, expiry, consume/refund) + worker wiring. Fakes only. */
import { test, beforeAll, afterAll } from "vitest";
import assert from "node:assert";
import { copyFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "../prisma/client-options.cjs";
import { AiQueueService } from "../dist/ai/ai-queue.service.js";
import { AiSolveService } from "../dist/ai/ai-solve.service.js";
import {
  BONUS_TTL_DAYS,
  REFERRAL_BONUS,
  REFERRAL_TEXT,
  REFERRER_DAILY_BIND_CAP,
  REFERRER_MONTHLY_CAP,
  bindReferral,
  bonusAvailable,
  consumeBonus,
  maybeGrantReferralOnFirstSolve,
  parseRefPayload,
  refundBonus,
} from "../dist/ai/ai-referral.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
const DAY = 86_400_000;

test("parseRefPayload: faqat ref_<id>; yaroqsizlar null", () => {
  assert.equal(parseRefPayload("ref_abc-12_X"), "abc-12_X");
  for (const bad of [
    "ref_",
    "ref",
    "abc",
    "ref_a b",
    "ref_a/b",
    "ref_" + "a".repeat(60),
    "REF_abc",
    "ref_a;drop",
    "",
  ])
    assert.equal(parseRefPayload(bad), null, bad);
  assert.equal(parseRefPayload(undefined), null);
});

let dir, prisma, svc, calls;
beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "airef-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  ensureAiSchema(raw);
  raw.close();
  prisma = new PrismaClient(prismaOptions("file:" + db.replace(/\\/g, "/")));
  process.env.AI_STORAGE_DIR = join(dir, "ai");
  svc = new AiSolveService(prisma, new AiQueueService(prisma));
});
afterAll(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

let seq = 0;
const tgBase = 950000;
const mkUser = (extra = {}) => {
  const n = ++seq;
  return prisma.user.create({
    data: { telegramId: String(tgBase + n), fullName: "R " + n, ...extra },
  });
};
const solved = (u, extra = {}) =>
  prisma.aiJob.create({
    data: { userId: u.id, kind: "image_solve", status: "done", finishedAt: new Date(), ...extra },
  });
const clean = async () => {
  await prisma.aiBonusAttempt.deleteMany({});
  await prisma.aiReferral.deleteMany({});
  await prisma.aiJob.deleteMany({});
  calls = [];
  svc.tgCall = async (method, body) => (calls.push({ method, body }), { ok: true });
};
const tgOf = (u) => u.telegramId;

test(
  "bind: bir marta; o'ziga-o'zi, takror, bir xil telegram id, yo'q referrer, bloklangan referrer, allaqachon yechgan rad etiladi",
  { skip },
  async () => {
    await clean();
    const a = await mkUser();
    const b = await mkUser();
    const c = await mkUser();
    assert.deepEqual(await bindReferral(prisma, tgOf(a), a.id), { ok: false, reason: "self" });
    assert.equal((await bindReferral(prisma, tgOf(b), "no-such-user")).reason, "no_referrer");
    assert.equal((await bindReferral(prisma, "999999999", a.id)).reason, "no_referee");
    assert.equal((await bindReferral(prisma, tgOf(b), "bad id!")).reason, "invalid");
    const ok = await bindReferral(prisma, tgOf(b), a.id);
    assert.equal(ok.ok, true);
    assert.deepEqual(
      await bindReferral(prisma, tgOf(b), a.id),
      { ok: false, reason: "already_bound" },
      "takror bind",
    );
    assert.deepEqual(
      await bindReferral(prisma, tgOf(b), c.id),
      { ok: false, reason: "already_bound" },
      "boshqa referrer bilan ham bir marta",
    );
    assert.equal(await prisma.aiReferral.count(), 1);
    // allaqachon yechgan foydalanuvchi bog'lanmaydi
    const d = await mkUser();
    await solved(d);
    assert.equal((await bindReferral(prisma, tgOf(d), a.id)).reason, "already_active");
    // bloklangan referrer
    const blocked = await mkUser({ isBlocked: true });
    const e = await mkUser();
    assert.equal((await bindReferral(prisma, tgOf(e), blocked.id)).reason, "no_referrer");
    // referrer telegram id'si bilan bir xil bo'lgan yangi akkaunt (self) — telegramId unique bo'lgani uchun foydalanuvchi bitta; self yuqorida tekshirildi
    assert.equal(await prisma.aiBonusAttempt.count(), 0, "bind bonus bermaydi");
  },
);

test("referrer kunlik bind limiti 30", { skip }, async () => {
  await clean();
  const ref = await mkUser();
  const now = new Date();
  for (let i = 0; i < REFERRER_DAILY_BIND_CAP; i++) {
    const u = await mkUser();
    assert.equal((await bindReferral(prisma, tgOf(u), ref.id, now)).ok, true);
  }
  const extra = await mkUser();
  assert.deepEqual(await bindReferral(prisma, tgOf(extra), ref.id, now), {
    ok: false,
    reason: "daily_cap",
  });
  // ertasi kuni yana mumkin
  assert.equal(
    (await bindReferral(prisma, tgOf(extra), ref.id, new Date(now.getTime() + 25 * 3_600_000))).ok,
    true,
  );
});

test(
  "grant: birinchi yechimda ikkala tomonga +2 (30 kun); takroriy chaqiruv va ikkinchi yechim bonus bermaydi",
  { skip },
  async () => {
    await clean();
    const a = await mkUser();
    const b = await mkUser();
    await bindReferral(prisma, tgOf(b), a.id);
    const now = new Date();
    const j1 = await solved(b);
    const g = await maybeGrantReferralOnFirstSolve(prisma, j1.id, now);
    assert.deepEqual(g, {
      granted: true,
      referrerTelegramId: tgOf(a),
      refereeTelegramId: tgOf(b),
      referrerAmount: 2,
      refereeAmount: 2,
      capped: false,
    });
    assert.equal(await bonusAvailable(prisma, a.id, now), REFERRAL_BONUS);
    assert.equal(await bonusAvailable(prisma, b.id, now), REFERRAL_BONUS);
    const row = await prisma.aiBonusAttempt.findFirst({ where: { userId: b.id } });
    assert.equal(row.expiresAt.getTime() - now.getTime(), BONUS_TTL_DAYS * DAY);
    assert.equal(
      (await maybeGrantReferralOnFirstSolve(prisma, j1.id, now)).reason,
      "already_granted",
    );
    const j2 = await solved(b);
    assert.equal(
      (await maybeGrantReferralOnFirstSolve(prisma, j2.id, now)).reason,
      "already_granted",
    );
    assert.equal(await prisma.aiBonusAttempt.count(), 2);
    // bir vaqtda ikkita ish tugasa ham bir marta
    const c = await mkUser();
    const d = await mkUser();
    await bindReferral(prisma, tgOf(d), c.id);
    const [x, y] = [await solved(d), await solved(d)];
    const both = await Promise.all([
      maybeGrantReferralOnFirstSolve(prisma, x.id, now),
      maybeGrantReferralOnFirstSolve(prisma, y.id, now),
    ]);
    assert.equal(both.filter((r) => r.granted).length, 1);
    assert.equal(await prisma.aiBonusAttempt.count({ where: { userId: c.id } }), 1);
  },
);

test(
  "grant salbiy: bog'lanmagan, yechilmagan/boshqa turdagi/yo'q ish, bonus yo'q",
  { skip },
  async () => {
    await clean();
    const a = await mkUser();
    const b = await mkUser();
    const lone = await solved(await mkUser());
    assert.equal((await maybeGrantReferralOnFirstSolve(prisma, lone.id)).reason, "no_referral");
    assert.equal((await maybeGrantReferralOnFirstSolve(prisma, "nope")).reason, "no_job");
    await bindReferral(prisma, tgOf(b), a.id);
    // bind dan oldin yechilgan ish bor edi -> bind rad etilardi; bu yerda bind qilingan, endi ishlar:
    for (const over of [
      { status: "failed" },
      { status: "running" },
      { kind: "explain" },
      { kind: "router", status: "failed" },
    ]) {
      const j = await solved(b, over);
      assert.equal(
        (await maybeGrantReferralOnFirstSolve(prisma, j.id)).reason,
        "not_solved",
        JSON.stringify(over),
      );
    }
    assert.equal(await prisma.aiBonusAttempt.count(), 0);
    assert.equal((await prisma.aiReferral.findFirst()).grantedAt, null);
  },
);

test(
  "oylik chegara: referrer oyiga +20 dan oshmaydi (referee baribir +2 oladi); keyingi oyda qayta ochiladi",
  { skip },
  async () => {
    await clean();
    const ref = await mkUser();
    const now = new Date("2026-11-15T10:00:00Z");
    const results = [];
    for (let i = 0; i < REFERRER_MONTHLY_CAP / REFERRAL_BONUS + 2; i++) {
      const u = await mkUser();
      await bindReferral(prisma, tgOf(u), ref.id, now);
      results.push(await maybeGrantReferralOnFirstSolve(prisma, (await solved(u)).id, now));
    }
    const referrerGot = results.map((r) => r.referrerAmount);
    assert.deepEqual(referrerGot.slice(0, 10), Array(10).fill(2));
    assert.deepEqual(referrerGot.slice(10), [0, 0], "11 va 12-do'st uchun referrerga bonus yo'q");
    assert.ok(results.slice(10).every((r) => r.capped && r.refereeAmount === 2));
    assert.equal(await bonusAvailable(prisma, ref.id, now), REFERRER_MONTHLY_CAP);
    const sum = (
      await prisma.aiBonusAttempt.aggregate({ _sum: { amount: true }, where: { userId: ref.id } })
    )._sum.amount;
    assert.equal(sum, 20);
    // qisman: 19 ga yetgan bo'lsa +1 beriladi
    const ref2 = await mkUser();
    await prisma.aiBonusAttempt.create({
      data: {
        userId: ref2.id,
        source: "referral_referrer",
        amount: 19,
        remaining: 0,
        expiresAt: new Date(now.getTime() + DAY),
        createdAt: now,
      },
    });
    const u2 = await mkUser();
    await bindReferral(prisma, tgOf(u2), ref2.id, now);
    assert.equal(
      (await maybeGrantReferralOnFirstSolve(prisma, (await solved(u2)).id, now)).referrerAmount,
      1,
    );
    // keyingi oy (Toshkent)
    const next = new Date("2026-12-02T10:00:00Z");
    const u3 = await mkUser();
    await bindReferral(prisma, tgOf(u3), ref.id, next);
    assert.equal(
      (await maybeGrantReferralOnFirstSolve(prisma, (await solved(u3)).id, next)).referrerAmount,
      2,
    );
  },
);

test(
  "bonus: consume eng erta tugaydiganidan; 0 bo'lsa null; muddati o'tgan hisoblanmaydi; refund miqdordan oshmaydi",
  { skip },
  async () => {
    await clean();
    const u = await mkUser();
    const now = new Date("2026-11-15T10:00:00Z");
    const mk = (amount, days, remaining = amount) =>
      prisma.aiBonusAttempt.create({
        data: {
          userId: u.id,
          source: "referral_referee",
          amount,
          remaining,
          expiresAt: new Date(now.getTime() + days * DAY),
          createdAt: now,
        },
      });
    await mk(2, 20);
    const early = await mk(1, 5);
    await mk(3, -1); // muddati o'tgan
    assert.equal(await bonusAvailable(prisma, u.id, now), 3);
    assert.equal(await consumeBonus(prisma, u.id, now), early.id, "avval tezroq tugaydigani");
    assert.equal(await bonusAvailable(prisma, u.id, now), 2);
    assert.ok(await consumeBonus(prisma, u.id, now));
    assert.ok(await consumeBonus(prisma, u.id, now));
    assert.equal(
      await consumeBonus(prisma, u.id, now),
      null,
      "tugadi (muddati o'tgani sarflanmaydi)",
    );
    assert.equal(await bonusAvailable(prisma, u.id, now), 0);
    assert.equal(await refundBonus(prisma, early.id), true);
    assert.equal(await refundBonus(prisma, early.id), false, "amount'dan oshmaydi");
    assert.equal(await refundBonus(prisma, "nope"), false);
    assert.equal(await bonusAvailable(prisma, u.id, now), 1);
    // tranzaksiya ichida va bir vaqtda: 1 ta qoldiq faqat bitta iste'molchiga
    const results = await Promise.all(
      [1, 2, 3].map(() => prisma.$transaction((tx) => consumeBonus(tx, u.id, now))),
    );
    assert.equal(results.filter(Boolean).length, 1);
  },
);

test(
  "worker: birinchi yechimdan keyin ikkala tomonga xabar; yechim chiqmasa bonus yo'q; xato asosiy oqimni buzmaydi",
  { skip },
  async () => {
    await clean();
    await prisma.aiConfig.deleteMany({});
    await prisma.aiConfig.create({ data: { enabled: true } });
    const sent = [];
    svc.sendRich = async () => 1;
    svc.sendText = async (c, t) => sent.push({ c, t });
    svc.sendDraft = async () => {};
    const a = await mkUser();
    const b = await mkUser();
    await bindReferral(prisma, tgOf(b), a.id);
    await svc.handleRequest({
      from: { id: Number(tgOf(b)), first_name: "B" },
      chatId: Number(tgOf(b)),
      messageId: 7,
      kind: "text",
      caption: "x+1=3",
    });
    svc.runPipeline = async () => ({
      status: "solved",
      message: "m",
      verified: true,
      cost_usd: 0.05,
      style: "short",
      problem_statement: "x+1=3",
    });
    await svc.tick();
    await new Promise((r) => setTimeout(r, 80));
    const texts = calls
      .filter((c) => c.method === "sendMessage")
      .map((c) => [c.body.chat_id, c.body.text]);
    assert.deepEqual(texts, [
      [Number(tgOf(b)), REFERRAL_TEXT.refereeGranted(2)],
      [Number(tgOf(a)), REFERRAL_TEXT.referrerGranted(2)],
    ]);
    assert.equal(await bonusAvailable(prisma, a.id), 2);
    // grant xatosi (prisma buzildi) — afterSolveReferral yutadi
    const orig = svc.prisma.aiReferral.findUnique;
    svc.prisma.aiReferral.findUnique = async () => {
      throw new Error("db down");
    };
    await assert.doesNotReject(svc.afterSolveReferral((await solved(b)).id));
    svc.prisma.aiReferral.findUnique = orig;
  },
);
