/** AiQueueService — haqiqiy SQLite (vaqtinchalik nusxa + migratsiya SQL) ustida. */
import { test, beforeAll, afterAll } from "vitest";
import assert from "node:assert";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "../prisma/client-options.cjs";
import { AiQueueService } from "../dist/ai/ai-queue.service.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const here = dirname(fileURLToPath(import.meta.url));
let dir, prisma, svc, uid, uid2;
const skip = !existsSync(SEED_DB) && "seed DB yo'q";

beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aiq-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  const have = new Set(
    raw
      .prepare("pragma table_info(users)")
      .all()
      .map((c) => c.name),
  );
  const tables = new Set(
    raw
      .prepare("select name from sqlite_master where type='table'")
      .all()
      .map((r) => r.name),
  );
  ensureAiSchema(raw);
  raw.close();
  prisma = new PrismaClient(prismaOptions("file:" + db.replace(/\\/g, "/")));
  svc = new AiQueueService(prisma);
  const mk = (tg) => prisma.user.create({ data: { telegramId: tg, fullName: "T " + tg } });
  uid = (await mk("910001")).id;
  uid2 = (await mk("910002")).id;
});

afterAll(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const setCfg = (data) =>
  prisma.aiConfig.upsert({ where: { id: "singleton" }, create: data, update: data });
const reset = () => prisma.aiJob.deleteMany({});

test("standart sozlama FAIL-CLOSED: enabled=false -> disabled", { skip }, async () => {
  await prisma.aiConfig.deleteMany({});
  assert.deepEqual(await svc.enqueue(uid, "image_solve"), { ok: false, reason: "disabled" });
  assert.equal((await svc.config()).enabled, false);
});

test("3 bepul/kun, 4-chisi rad; boshqa foydalanuvchi mustaqil", { skip }, async () => {
  await reset();
  await setCfg({ enabled: true });
  for (let i = 0; i < 3; i++) assert.equal((await svc.enqueue(uid, "image_solve")).ok, true);
  assert.deepEqual(await svc.enqueue(uid, "image_solve"), { ok: false, reason: "daily_limit" });
  assert.equal((await svc.enqueue(uid2, "image_solve")).ok, true);
  assert.equal((await svc.usage(uid)).remainingFree, 0);
});

test(
  "xato bilan tugagan ish kvotani QAYTARADI, lekin xarajati byudjetda qoladi",
  { skip },
  async () => {
    await reset();
    await setCfg({ enabled: true });
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await svc.enqueue(uid, "image_solve")).jobId);
    assert.equal((await svc.enqueue(uid, "image_solve")).ok, false);
    await svc.fail(ids[0], "provider_timeout", 0.04);
    assert.equal((await svc.usage(uid)).remainingFree, 1, "failed hisoblanmaydi");
    assert.equal((await svc.enqueue(uid, "image_solve")).ok, true);
    const f = await prisma.aiJob.findUnique({ where: { id: ids[0] } });
    assert.equal(f.status, "failed");
    assert.equal(f.costUsd, 0.04);
  },
);

test(
  "byudjet to'xtatgichi: sarf chegaraga yetsa rad + admin ogohlantirish BIR marta",
  { skip },
  async () => {
    await reset();
    await setCfg({ enabled: true, monthlyBudgetUsd: 1, estCostUsd: 0.25, budgetAlertMonth: null });
    const a = await svc.enqueue(uid, "image_solve");
    await svc.complete(a.jobId, 0.8); // sarf 0.8; keyingisi 0.8+0.25 > 1
    const alerts = [];
    svc.alertAdmins = async (t) => alerts.push(t);
    assert.deepEqual(await svc.enqueue(uid2, "image_solve"), { ok: false, reason: "budget" });
    assert.deepEqual(await svc.enqueue(uid2, "image_solve"), { ok: false, reason: "budget" });
    assert.equal(alerts.length, 1, "ogohlantirish oyiga bir marta");
    assert.match(alerts[0], /byudjeti tugadi/);
  },
);

test(
  "kutilayotgan ishlar zaxirasi: ko'p navbat byudjetdan oshib ketishga yo'l qo'ymaydi",
  { skip },
  async () => {
    await reset();
    await setCfg({
      enabled: true,
      monthlyBudgetUsd: 1,
      estCostUsd: 0.4,
      dailyFreeLimit: 50,
      budgetAlertMonth: "2026-11",
    });
    svc.alertAdmins = async () => {};
    assert.equal((await svc.enqueue(uid, "image_solve")).ok, true); // 0 + 0 + 0.4 <= 1
    assert.equal((await svc.enqueue(uid, "image_solve")).ok, true); // 0.4 zaxira + 0.4 <= 1
    assert.deepEqual(await svc.enqueue(uid, "image_solve"), { ok: false, reason: "budget" }); // 0.8 + 0.4 > 1
  },
);

test("parallel navbat: poyga bo'lmaydi (limit 3 dan oshmaydi)", { skip }, async () => {
  await reset();
  await setCfg({
    enabled: true,
    monthlyBudgetUsd: 50,
    estCostUsd: 0.25,
    dailyFreeLimit: 3,
    budgetAlertMonth: null,
  });
  const rs = await Promise.all(
    Array.from({ length: 8 }, () =>
      svc.enqueue(uid, "image_solve").catch((e) => ({ ok: false, reason: "err:" + e.code })),
    ),
  );
  const okN = rs.filter((r) => r.ok).length;
  assert.ok(okN <= 3, `parallel ${okN} ta ruxsat berildi`);
  assert.equal(await prisma.aiJob.count({ where: { userId: uid } }), okN);
});

test(
  "recoverStuck: osilib qolgan ish yopiladi va kvota qaytadi; yangi ish tegmaydi",
  { skip },
  async () => {
    await reset();
    await setCfg({ enabled: true, dailyFreeLimit: 3, budgetAlertMonth: null });
    const old = await prisma.aiJob.create({
      data: {
        userId: uid,
        kind: "image_solve",
        status: "running",
        createdAt: new Date(Date.now() - 3_600_000),
      },
    });
    const fresh = await prisma.aiJob.create({
      data: { userId: uid, kind: "image_solve", status: "queued" },
    });
    assert.equal(await svc.recoverStuck(), 1);
    assert.equal((await prisma.aiJob.findUnique({ where: { id: old.id } })).status, "failed");
    assert.equal((await prisma.aiJob.findUnique({ where: { id: fresh.id } })).status, "queued");
  },
);
