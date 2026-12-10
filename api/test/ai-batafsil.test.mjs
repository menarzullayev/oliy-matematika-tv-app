/** "Batafsil" button: pure decision matrix + AiSolveService on a real SQLite copy with fake pipeline/Telegram. */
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
  BF_DAILY_PER_USER,
  BF_MAX_CONCURRENT,
  BF_TEXT,
  BF_TTL_MS,
  bfKeyboard,
  decideBatafsil,
  parseBfData,
} from "../dist/ai/domain/batafsil.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
const UUID = "123e4567-e89b-12d3-a456-426614174000";
const LONG = "Batafsil yechim. ".repeat(40);

// ───────── pure ─────────
test("parseBfData / bfKeyboard: qat'iy uuid; callback_data 64 baytdan oshmaydi", () => {
  assert.equal(parseBfData(`bf:${UUID}`), UUID);
  for (const bad of [
    "bf:",
    "bf:xyz",
    `bf:${UUID}:1`,
    `ai:${UUID}:0`,
    `bf:${UUID}x`,
    "bf:../../etc",
  ])
    assert.equal(parseBfData(bad), null, bad);
  const kb = bfKeyboard(UUID);
  assert.equal(kb.inline_keyboard[0][0].callback_data, `bf:${UUID}`);
  assert.ok(Buffer.byteLength(kb.inline_keyboard[0][0].callback_data) <= 64);
});

const base = () => ({
  status: "done",
  createdAt: 1_000_000,
  meta: { solution: "s", statement: "t" },
  now: 1_000_000 + 60_000,
  userDayCount: 0,
  userRunning: 0,
  globalRunning: 0,
});
test("decideBatafsil: yo'l xaritasi va rad etish tartibi", () => {
  assert.deepEqual(decideBatafsil(base()), { act: "start" });
  const deny = (over, text) =>
    assert.deepEqual(decideBatafsil({ ...base(), ...over }), { act: "deny", toast: text });
  deny({ status: "failed" }, BF_TEXT.missing);
  deny({ status: "awaiting" }, BF_TEXT.missing);
  deny({ meta: { statement: "t" } }, BF_TEXT.missing);
  deny({ meta: { solution: "s" } }, BF_TEXT.missing);
  deny({ now: 1_000_000 + BF_TTL_MS + 1 }, BF_TEXT.stale);
  deny({ meta: { solution: "s", statement: "t", bfState: "done" } }, BF_TEXT.done);
  deny(
    { meta: { solution: "s", statement: "t", bfState: "running", bfAt: 1_000_000 + 30_000 } },
    BF_TEXT.running,
  );
  assert.deepEqual(
    decideBatafsil({
      ...base(),
      meta: { solution: "s", statement: "t", bfState: "running", bfAt: 1 },
    }),
    { act: "start" },
    "eskirgan 'running' qayta ishga tushadi",
  );
  deny({ meta: { solution: "s", statement: "t", bfState: "failed", bfTries: 2 } }, BF_TEXT.tries);
  assert.equal(
    decideBatafsil({
      ...base(),
      meta: { solution: "s", statement: "t", bfState: "failed", bfTries: 1 },
    }).act,
    "start",
  );
  deny({ userDayCount: BF_DAILY_PER_USER }, BF_TEXT.daily);
  deny({ userRunning: 1 }, BF_TEXT.userBusy);
  deny({ globalRunning: BF_MAX_CONCURRENT }, BF_TEXT.busy);
});

// ───────── DB ─────────
let dir, prisma, queue, svc, sent, calls, expandCalls;
beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aibf-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  ensureAiSchema(raw);
  raw.close();
  prisma = new PrismaClient(prismaOptions("file:" + db.replace(/\\/g, "/")));
  queue = new AiQueueService(prisma);
  process.env.AI_STORAGE_DIR = join(dir, "ai");
  svc = new AiSolveService(prisma, queue);
});
afterAll(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const fresh = async (cfg = {}) => {
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true, ...cfg } });
  sent = [];
  calls = [];
  expandCalls = [];
  svc.sendRich = async (chat, md, reply, markup) =>
    sent.push({ t: "rich", chat, md, reply, markup });
  svc.sendText = async (chat, txt, reply) => sent.push({ t: "text", chat, txt, reply });
  svc.sendDraft = async () => {};
  svc.tgCall = async (method, body) => (calls.push({ method, body }), { ok: true });
  svc.runExpand = async (statement, solution) => (
    expandCalls.push({ statement, solution }),
    { status: "ok", message: LONG, cost_usd: 0.03, path: "expand", attempts: 1 }
  );
};
const tg = 930000;
const mkUser = (n) =>
  prisma.user.upsert({
    where: { telegramId: String(tg + n) },
    create: { telegramId: String(tg + n), fullName: "BF " + n },
    update: {},
  });
const mkJob = async (user, over = {}, meta = {}) =>
  prisma.aiJob.create({
    data: {
      userId: user.id,
      kind: "image_solve",
      status: "done",
      costUsd: 0.07,
      createdAt: new Date(),
      finishedAt: new Date(),
      meta: JSON.stringify({ solution: "## Yechim\n$$x=2$$", statement: "x+1=3", ...meta }),
      ...over,
    },
  });
const press = (n, job, extra = {}) =>
  svc.handleCallback({
    from: { id: tg + n },
    chatId: tg + n,
    messageId: 55,
    data: `bf:${job.id}`,
    ...extra,
  });
const settled = async (id) => {
  for (let i = 0; i < 100; i++) {
    const j = await prisma.aiJob.findUnique({ where: { id } });
    if (JSON.parse(j.meta).bfState !== "running") return j;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("batafsil did not settle");
};

test(
  "worker: ixcham yechim ostida 'Batafsil' tugmasi; meta'ga yechim/shart/provider saqlanadi",
  { skip },
  async () => {
    await fresh();
    await svc.handleRequest({
      from: { id: tg + 1, first_name: "A" },
      chatId: tg + 1,
      messageId: 7,
      kind: "text",
      caption: "x+1=3",
    });
    svc.runPipeline = async () => ({
      status: "solved",
      message: "## Yechim\n$$x=2$$",
      verified: true,
      cost_usd: 0.05,
      final_answer: "x=2",
      style: "short",
      problem_statement: "x+1=3",
      provider: "subscription",
    });
    await svc.tick();
    await new Promise((r) => setTimeout(r, 60));
    const j = await prisma.aiJob.findFirst();
    assert.equal(j.status, "done");
    const meta = JSON.parse(j.meta);
    assert.equal(meta.solution, "## Yechim\n$$x=2$$");
    assert.equal(meta.statement, "x+1=3");
    assert.equal(meta.provider, "subscription");
    assert.equal(sent[0].markup.inline_keyboard[0][0].callback_data, `bf:${j.id}`);
  },
);

test("worker: 'full' uslubda tugma yo'q", { skip }, async () => {
  await fresh();
  await svc.handleRequest({
    from: { id: tg + 2, first_name: "A" },
    chatId: tg + 2,
    messageId: 7,
    kind: "text",
    caption: "x+1=3",
  });
  svc.runPipeline = async () => ({
    status: "solved",
    message: "m",
    verified: true,
    cost_usd: 0.05,
    style: "full",
  });
  await svc.tick();
  await new Promise((r) => setTimeout(r, 60));
  // [workstream F2] no Batafsil/Mashq for "full", but the 👍/👎/📤 row is always there
  assert.equal(sent[0].markup.inline_keyboard.length, 1);
  assert.ok(
    !sent[0].markup.inline_keyboard
      .flat()
      .some((b) => String(b.callback_data ?? "").startsWith("bf:")),
  );
});

test(
  "tugma: yangi xabar yuboriladi, kvota SARFLANMAYDI, ish yaratilmaydi, xarajat asl ishga qo'shiladi, tugma olib tashlanadi",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(3);
    const job = await mkJob(u);
    const before = await queue.usage(u.id);
    const r = await press(3, job);
    assert.equal(r.toast, BF_TEXT.started);
    const j = await settled(job.id);
    const meta = JSON.parse(j.meta);
    assert.equal(meta.bfState, "done");
    assert.equal(meta.bfTries, 1);
    assert.ok(Math.abs(meta.bfCost - 0.03) < 1e-9);
    assert.ok(Math.abs(j.costUsd - 0.1) < 1e-9, `asl xarajat 0.07 + 0.03, got ${j.costUsd}`);
    assert.equal(meta.solution, "## Yechim\n$$x=2$$", "avvalgi meta saqlanadi");
    assert.deepEqual(expandCalls, [{ statement: "x+1=3", solution: "## Yechim\n$$x=2$$" }]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].t, "rich");
    assert.equal(sent[0].md, LONG);
    assert.equal(sent[0].reply, 55);
    const clear = calls.filter((c) => c.method === "editMessageReplyMarkup");
    assert.deepEqual(clear, [
      {
        method: "editMessageReplyMarkup",
        body: { chat_id: tg + 3, message_id: 55, reply_markup: { inline_keyboard: [] } },
      },
    ]);
    assert.equal(await prisma.aiJob.count(), 1, "yangi ish yaratilmadi");
    assert.deepEqual(await queue.usage(u.id), before, "kunlik kvota o'zgarmadi");
  },
);

test(
  "ikki marta bosish (ketma-ket va bir vaqtda) — bir marta ishlaydi, xarajat bir marta",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(4);
    const job = await mkJob(u);
    const rs = await Promise.all([press(4, job), press(4, job), press(4, job)]);
    assert.equal(rs.filter((r) => r.toast === BF_TEXT.started).length, 1, "faqat bittasi boshladi");
    await settled(job.id);
    const again = await press(4, job);
    assert.equal(again.toast, BF_TEXT.done);
    assert.equal(expandCalls.length, 1);
    assert.equal(sent.filter((s) => s.t === "rich").length, 1);
    assert.ok(
      Math.abs((await prisma.aiJob.findUnique({ where: { id: job.id } })).costUsd - 0.1) < 1e-9,
    );
  },
);

test(
  "xavfsizlik: begona foydalanuvchi, noma'lum/yaroqsiz data, mavjud bo'lmagan ish, bajarilmagan ish — hech narsa ishlamaydi",
  { skip },
  async () => {
    await fresh();
    const a = await mkUser(5);
    const b = await mkUser(6);
    const job = await mkJob(a);
    assert.equal((await press(6, job)).toast, BF_TEXT.gone, "boshqa odamning tugmasi");
    assert.equal(
      (await svc.handleCallback({ from: { id: tg + 5 }, data: "bf:zzz" })).toast,
      "Noma'lum tugma",
    );
    assert.equal(
      (await svc.handleCallback({ from: { id: tg + 5 }, data: `bf:${UUID}` })).toast,
      BF_TEXT.gone,
    );
    assert.equal(
      (await svc.handleCallback({ from: { id: 1 }, data: `bf:${job.id}` })).toast,
      BF_TEXT.gone,
      "ro'yxatdan o'tmagan",
    );
    const failedJob = await mkJob(a, { status: "failed" });
    assert.equal((await press(5, failedJob)).toast, BF_TEXT.missing);
    const queued = await mkJob(a, { status: "queued" });
    assert.equal((await press(5, queued)).toast, BF_TEXT.missing);
    assert.equal(expandCalls.length, 0);
    void b;
  },
);

test("eskirgan tugma (24 soatdan eski) rad", { skip }, async () => {
  await fresh();
  const u = await mkUser(7);
  const job = await mkJob(u, { createdAt: new Date(Date.now() - BF_TTL_MS - 60_000) });
  assert.equal((await press(7, job)).toast, BF_TEXT.stale);
  assert.equal(expandCalls.length, 0);
});

test(
  "xato: uzr xabari, xarajat baribir yoziladi, tugma qoladi, 2-urinish mumkin, 3-sidan keyin rad",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(8);
    const job = await mkJob(u);
    svc.runExpand = async () => ({ status: "error", error: "SECRET internal", cost_usd: 0.04 });
    assert.equal((await press(8, job)).toast, BF_TEXT.started);
    let j = await settled(job.id);
    assert.equal(JSON.parse(j.meta).bfState, "failed");
    assert.ok(Math.abs(j.costUsd - 0.11) < 1e-9, "muvaffaqiyatsiz urinish ham byudjetda");
    assert.equal(sent[0].txt, BF_TEXT.failed);
    assert.ok(!JSON.stringify(sent).includes("SECRET"), "ichki xato foydalanuvchiga sizmaydi");
    assert.ok(!calls.some((c) => c.method === "editMessageReplyMarkup"), "tugma olib tashlanmadi");
    assert.equal((await press(8, job)).toast, BF_TEXT.started, "2-urinish mumkin");
    j = await settled(job.id);
    assert.equal(sent[1].txt, BF_TEXT.failedFinal);
    assert.equal((await press(8, job)).toast, BF_TEXT.tries, "urinishlar tugadi");
    assert.equal(
      JSON.parse((await prisma.aiJob.findUnique({ where: { id: job.id } })).meta).bfTries,
      2,
    );
  },
);

test(
  "xizmat o'chiq yoki oylik byudjet tugagan bo'lsa tugma ishlamaydi (xarajat sarflanmaydi)",
  { skip },
  async () => {
    await fresh({ enabled: false });
    const u = await mkUser(9);
    const job = await mkJob(u);
    assert.equal((await press(9, job)).toast, BF_TEXT.disabled);
    await fresh({ monthlyBudgetUsd: 0.05 });
    const job2 = await mkJob(u, { costUsd: 0.07 });
    assert.equal((await press(9, job2)).toast, BF_TEXT.disabled, "byudjet tugagan");
    assert.equal(expandCalls.length, 0);
    assert.equal(
      JSON.parse((await prisma.aiJob.findUnique({ where: { id: job2.id } })).meta).bfState,
      undefined,
      "holat o'zgarmadi",
    );
  },
);

test(
  "foydalanuvchi limitlari: kuniga 10 ta; bir vaqtda 1 ta (boshqa ish bo'yicha ham)",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(10);
    for (let i = 0; i < BF_DAILY_PER_USER; i++)
      await mkJob(u, {}, { bfState: "done", bfAt: Date.now() });
    const j11 = await mkJob(u);
    assert.equal((await press(10, j11)).toast, BF_TEXT.daily);
    await fresh();
    const w = await mkUser(11);
    await mkJob(w, {}, { bfState: "running", bfAt: Date.now() });
    const other = await mkJob(w);
    assert.equal((await press(11, other)).toast, BF_TEXT.userBusy);
    await fresh();
    const z = await mkUser(12);
    await mkJob(z, {}, { bfState: "running", bfAt: Date.now() - 60 * 60_000 }); // eskirgan 'running' to'sqinlik qilmaydi
    const ok = await mkJob(z);
    assert.equal((await press(12, ok)).toast, BF_TEXT.started);
    await settled(ok.id);
  },
);

test(
  "global parallel chegara: BF_MAX_CONCURRENT dan ortiq bir vaqtda ishlamaydi",
  { skip },
  async () => {
    await fresh();
    let release;
    const gate = new Promise((r) => (release = r));
    svc.runExpand = async () => (await gate, { status: "ok", message: LONG, cost_usd: 0.01 });
    const users = [];
    for (let i = 0; i < BF_MAX_CONCURRENT + 1; i++) users.push(await mkUser(20 + i));
    const jobs = [];
    for (const u of users) jobs.push(await mkJob(u));
    const toasts = [];
    for (let i = 0; i < users.length; i++) toasts.push((await press(20 + i, jobs[i])).toast);
    assert.deepEqual(
      toasts,
      [BF_TEXT.started, BF_TEXT.started, BF_TEXT.busy].slice(0, users.length),
    );
    release();
    await settled(jobs[0].id);
    await settled(jobs[1].id);
  },
);
