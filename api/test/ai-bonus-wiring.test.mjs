/** [merge] Referral bonus attempts feed the quota through AiSolveService's constructor wiring (real SQLite). */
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
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
let dir, prisma, queue, uid;

beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aibonus-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  ensureAiSchema(raw);
  raw.close();
  prisma = new PrismaClient(prismaOptions("file:" + db.split("\\").join("/")));
  queue = new AiQueueService(prisma);
  new AiSolveService(prisma, queue); // constructor wires queue.bonus
  await prisma.aiConfig.upsert({
    where: { id: "singleton" },
    create: { enabled: true, dailyFreeLimit: 1, monthlyBudgetUsd: 50 },
    update: { enabled: true, dailyFreeLimit: 1, monthlyBudgetUsd: 50 },
  });
  uid = (await prisma.user.create({ data: { telegramId: "930001", fullName: "B" } })).id;
});
afterAll(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const grant = (n, expiresAt) =>
  prisma.aiBonusAttempt.create({
    data: {
      userId: uid,
      source: "referral_referrer",
      referralId: "r-" + Math.random(),
      amount: n,
      remaining: n,
      expiresAt,
    },
  });

test("bonus kunlik limit tugagach sarflanadi; bonus tugagach daily_limit", { skip }, async () => {
  const future = new Date(Date.now() + 86400_000);
  await grant(1, future);
  const first = await queue.enqueue(uid, "image_solve");
  assert.equal(first.ok, true, "kunlik bepul urinish");
  const second = await queue.enqueue(uid, "image_solve");
  assert.equal(second.ok, true, "bonus urinish");
  assert.equal(second.bonus, true);
  const third = await queue.enqueue(uid, "image_solve");
  assert.deepEqual([third.ok, third.reason], [false, "daily_limit"], "bonus qolmadi");
});

test("muddati o'tgan bonus ishlamaydi", { skip }, async () => {
  await prisma.aiJob.deleteMany({});
  await prisma.aiBonusAttempt.deleteMany({});
  await grant(3, new Date(Date.now() - 1000));
  assert.equal((await queue.enqueue(uid, "image_solve")).ok, true);
  const r = await queue.enqueue(uid, "image_solve");
  assert.deepEqual([r.ok, r.reason], [false, "daily_limit"]);
});
