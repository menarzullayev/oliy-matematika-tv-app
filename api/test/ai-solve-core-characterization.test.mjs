/**
 * Characterization of AiSolveService before its ports move (no behaviour is changed here).
 * Real SQLite copy of the e2e seed; the Python pipeline, scanner and Telegram calls are replaced by fakes.
 * Pins: job outcomes of process(), the photo choice flow, the choice buttons (ai:<job>:<n|all|cancel>), choice expiry, cleanProblems.
 */
import { test, beforeAll, afterAll } from "vitest";
import assert from "node:assert";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  existsSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "../prisma/client-options.cjs";
import { AiQueueService } from "../dist/ai/ai-queue.service.js";
import { AiSolveService } from "../dist/ai/ai-solve.service.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const skip = !existsSync(SEED_DB) && "seed DB yo'q";
let dir, prisma, queue, svc, sent, choices;

beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aisolve-char-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  ensureAiSchema(raw);
  const userCols = new Set(
    raw
      .prepare("select name from pragma_table_info('users')")
      .all()
      .map((r) => r.name),
  );
  if (!userCols.has("reply_lang"))
    raw.exec(
      readFileSync(
        join(here, "..", "prisma", "migrations", "20261115120000_user_reply_lang", "migration.sql"),
        "utf8",
      ),
    );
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

const fresh = async () => {
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true } });
  sent = [];
  choices = [];
  svc.guard.reset();
  svc.sendRich = async (chat, md, reply) => {
    sent.push({ t: "rich", chat, md, reply });
    return 555;
  };
  svc.sendText = async (chat, txt, reply) => sent.push({ t: "text", chat, txt, reply });
  svc.sendDraft = async () => {};
  svc.sendChoice = async (chat, jobId, problems, reply) =>
    choices.push({ chat, jobId, problems, reply });
  svc.runScan = async () => ({ status: "scan", problems: [], cost_usd: 0 });
  svc.runPipeline = async () => ({ status: "error", error: "unexpected_pipeline_call" });
};

let uid = 0;
const mkUser = async () => {
  uid += 1;
  return prisma.user.create({ data: { telegramId: String(930000 + uid), fullName: "C" + uid } });
};
/** Enqueues an image_solve job (unlimited, so quota is not part of the case) and returns its row. */
const mkJob = async (user, meta) => {
  const r = await queue.enqueue(user.id, "image_solve", meta, new Date(), { unlimited: true });
  assert.equal(r.ok, true);
  return prisma.aiJob.findUnique({ where: { id: r.jobId } });
};
const runJob = async (job) => {
  const row = await prisma.aiJob.findUnique({ where: { id: job.id } });
  await svc.process({ id: row.id, userId: row.userId, meta: JSON.parse(row.meta ?? "{}") });
  return prisma.aiJob.findUnique({ where: { id: row.id } });
};
const textMeta = (over = {}) => ({
  chatId: 9400,
  messageId: 7,
  kind: "text",
  caption: "x^2=4 ni yeching",
  ...over,
});

test("processJob: solved and verified -> done, real cost, result stored in meta, answer sent with feedback row", async () => {
  await fresh();
  const u = await mkUser();
  svc.runPipeline = async () => ({
    status: "solved",
    message: "Javob: 2",
    verified: true,
    cost_usd: 0.02,
    final_answer: "2",
    provider: "claude",
    style: "short",
  });
  const j = await runJob(await mkJob(u, textMeta()));
  assert.equal(j.status, "done");
  assert.equal(Number(j.costUsd), 0.02);
  const m = JSON.parse(j.meta);
  assert.equal(m.final_answer, "2");
  assert.equal(m.verified, true);
  assert.equal(m.provider, "claude");
  assert.equal(m.resultMsgId, 555);
  const rich = sent.find((s) => s.t === "rich");
  assert.ok(rich, "answer was sent");
  assert.equal(rich.chat, 9400);
  assert.equal(rich.md, "Javob: 2");
  assert.equal(rich.reply, 7);
});

test("processJob: solved but not verified -> the warning is appended to the answer; meta says verified false", async () => {
  await fresh();
  const u = await mkUser();
  svc.runPipeline = async () => ({
    status: "solved",
    message: "Javob: 3",
    verified: false,
    cost_usd: 0.01,
    provider: "claude",
    style: "long",
  });
  const j = await runJob(await mkJob(u, textMeta()));
  assert.equal(j.status, "done");
  assert.equal(JSON.parse(j.meta).verified, false);
  const rich = sent.find((s) => s.t === "rich");
  assert.match(rich.md, /^Javob: 3\n\n> ⚠️ Tekshiruvchi/);
});

test("processJob: pipeline status error -> failed with its error, cost kept, generic failure text sent", async () => {
  await fresh();
  const u = await mkUser();
  svc.runPipeline = async () => ({ status: "error", error: "timeout", cost_usd: 0.03 });
  const j = await runJob(await mkJob(u, textMeta()));
  assert.equal(j.status, "failed");
  assert.equal(j.error, "timeout");
  assert.equal(Number(j.costUsd), 0.03);
  assert.equal(sent.filter((s) => s.t === "rich").length, 0);
  assert.equal(sent.filter((s) => s.t === "text").length, 1);
});

test("processJob: unsolved result -> the note is sent, job failed with the status, cost stays on the budget", async () => {
  await fresh();
  const u = await mkUser();
  svc.runPipeline = async () => ({
    status: "clarify",
    question: "Rasm aniq emas",
    cost_usd: 0.004,
  });
  const j = await runJob(await mkJob(u, textMeta()));
  assert.equal(j.status, "failed");
  assert.equal(j.error, "clarify");
  assert.equal(Number(j.costUsd), 0.004);
  const note = sent.find((s) => s.t === "text");
  assert.equal(note.txt, "Rasm aniq emas");
});

test("processJob: pipeline throws -> failed with the message, failure text sent", async () => {
  await fresh();
  const u = await mkUser();
  svc.runPipeline = async () => {
    throw new Error("boom");
  };
  const j = await runJob(await mkJob(u, textMeta()));
  assert.equal(j.status, "failed");
  assert.equal(j.error, "boom");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].t, "text");
});

test("processJob: photo missing on disk -> failed with image_missing, nothing solved", async () => {
  await fresh();
  const u = await mkUser();
  let ran = false;
  svc.runPipeline = async () => {
    ran = true;
    return { status: "solved", message: "x", cost_usd: 0 };
  };
  const j = await runJob(await mkJob(u, textMeta({ kind: "photo" })));
  assert.equal(j.status, "failed");
  assert.equal(j.error, "image_missing");
  assert.equal(ran, false);
});

test("processJob: photo with two or more problems -> awaiting with the scan cost; choice is sent; image is kept", async () => {
  await fresh();
  const u = await mkUser();
  svc.runScan = async () => ({
    status: "scan",
    problems: [
      { n: "1", title: "birinchi" },
      { n: "2", title: "ikkinchi" },
    ],
    cost_usd: 0.01,
  });
  let ran = false;
  svc.runPipeline = async () => {
    ran = true;
    return { status: "solved", message: "x", cost_usd: 0 };
  };
  const meta = textMeta({ kind: "photo", caption: "" });
  const created = await mkJob(u, meta);
  const img = svc.imagePath(created.id);
  mkdirSync(dirname(img), { recursive: true });
  writeFileSync(img, "x");
  const j = await runJob(created);
  assert.equal(j.status, "awaiting");
  assert.equal(Number(j.costUsd), 0.01);
  const stored = JSON.parse(j.meta);
  assert.equal(stored.scanned, true);
  assert.equal(stored.problems.length, 2);
  assert.equal(ran, false);
  assert.equal(choices.length, 1);
  assert.equal(choices[0].jobId, created.id);
  assert.equal(existsSync(img), true, "image stays while the choice is pending");
});

test("processJob: photo with one problem -> no choice, pipeline runs, scan cost is added to the total", async () => {
  await fresh();
  const u = await mkUser();
  svc.runScan = async () => ({
    status: "scan",
    problems: [{ n: "1", title: "yagona" }],
    cost_usd: 0.01,
  });
  svc.runPipeline = async () => ({ status: "solved", message: "Yechim", cost_usd: 0.02 });
  const created = await mkJob(u, textMeta({ kind: "photo", caption: "" }));
  const img = svc.imagePath(created.id);
  mkdirSync(dirname(img), { recursive: true });
  writeFileSync(img, "x");
  const j = await runJob(created);
  assert.equal(j.status, "done");
  assert.equal(choices.length, 0);
  assert.equal(Number(j.costUsd), 0.03);
  assert.equal(existsSync(img), false, "image is deleted when the job finishes");
});

test("choice buttons: owner picks problem n -> queued with that selection, second press refused", async () => {
  await fresh();
  const u = await mkUser();
  const job = await mkJob(u, textMeta({ kind: "photo" }));
  await prisma.aiJob.update({
    where: { id: job.id },
    data: {
      status: "awaiting",
      meta: JSON.stringify({
        ...textMeta(),
        problems: [
          { n: "1", title: "a" },
          { n: "3", title: "b" },
        ],
      }),
    },
  });
  const cb = { from: { id: Number(930000 + uid) }, data: `ai:${job.id}:1` };
  const r = await svc.handleCallback(cb);
  assert.equal(r.toast, "Qabul qilindi");
  assert.match(r.edit, /Tanlandi: <b>3<\/b>-masala/);
  const q = await prisma.aiJob.findUnique({ where: { id: job.id } });
  assert.equal(q.status, "queued");
  assert.equal(JSON.parse(q.meta).selection, "3");
  const again = await svc.handleCallback(cb);
  assert.match(again.toast, /muddati o'tgan|allaqachon/);
});

test("choice buttons: 'all' selects every problem; unknown index is refused and the job stays awaiting", async () => {
  await fresh();
  const u = await mkUser();
  const job = await mkJob(u, textMeta({ kind: "photo" }));
  await prisma.aiJob.update({
    where: { id: job.id },
    data: {
      status: "awaiting",
      meta: JSON.stringify({ ...textMeta(), problems: [{ n: "1", title: "a" }] }),
    },
  });
  const bad = await svc.handleCallback({ from: { id: 930000 + uid }, data: `ai:${job.id}:7` });
  assert.equal(bad.toast, "Noma'lum tanlov");
  assert.equal((await prisma.aiJob.findUnique({ where: { id: job.id } })).status, "awaiting");
  const all = await svc.handleCallback({ from: { id: 930000 + uid }, data: `ai:${job.id}:all` });
  assert.equal(all.toast, "Qabul qilindi");
  assert.equal(
    JSON.parse((await prisma.aiJob.findUnique({ where: { id: job.id } })).meta).selection,
    "all",
  );
});

test("choice buttons: cancel by the owner -> failed as cancelled, free attempt returned (not counted), image removed", async () => {
  await fresh();
  const u = await mkUser();
  const job = await mkJob(u, textMeta({ kind: "photo" }));
  await prisma.aiJob.update({ where: { id: job.id }, data: { status: "awaiting" } });
  const img = svc.imagePath(job.id);
  mkdirSync(dirname(img), { recursive: true });
  writeFileSync(img, "x");
  const r = await svc.handleCallback({ from: { id: 930000 + uid }, data: `ai:${job.id}:cancel` });
  assert.equal(r.toast, "Bekor qilindi");
  assert.match(r.edit, /Bepul urinishingiz qaytarildi/);
  const j = await prisma.aiJob.findUnique({ where: { id: job.id } });
  assert.equal(j.status, "failed");
  assert.equal(j.error, "cancelled");
  assert.equal(existsSync(img), false);
  assert.equal(
    (await queue.usage(u.id)).usedToday,
    0,
    "a cancelled job is not counted against the quota",
  );
});

test("choice buttons: another user cannot touch the job", async () => {
  await fresh();
  const owner = await mkUser();
  const other = await mkUser();
  const job = await mkJob(owner, textMeta({ kind: "photo" }));
  await prisma.aiJob.update({ where: { id: job.id }, data: { status: "awaiting" } });
  const r = await svc.handleCallback({
    from: { id: Number(other.telegramId) },
    data: `ai:${job.id}:all`,
  });
  assert.match(r.toast, /muddati o'tgan|allaqachon/);
  assert.equal((await prisma.aiJob.findUnique({ where: { id: job.id } })).status, "awaiting");
});

test("expireAwaiting: a choice older than 15 minutes -> failed as choice_timeout; a fresh one stays", async () => {
  await fresh();
  const u = await mkUser();
  const old = await mkJob(u, textMeta({ kind: "photo" }));
  const fresh1 = await mkJob(u, textMeta({ kind: "photo" }));
  await prisma.aiJob.update({ where: { id: old.id }, data: { status: "awaiting" } });
  await prisma.aiJob.update({ where: { id: fresh1.id }, data: { status: "awaiting" } });
  const later = new Date(Date.now() + 60 * 60_000);
  await prisma.aiJob.update({ where: { id: fresh1.id }, data: { createdAt: later } });
  const n = await svc.expireAwaiting(new Date(Date.now() + 30 * 60_000));
  assert.equal(n, 1);
  const a = await prisma.aiJob.findUnique({ where: { id: old.id } });
  assert.equal(a.status, "failed");
  assert.equal(a.error, "choice_timeout");
  assert.equal((await prisma.aiJob.findUnique({ where: { id: fresh1.id } })).status, "awaiting");
});

test("cleanProblems: at most 8 items, markup characters removed, title 60 chars, empty number replaced by position", () => {
  const out = svc.cleanProblems([
    { n: "<1>", title: "a<b>&c\nd" },
    { n: "", title: "x".repeat(100) },
    ...Array.from({ length: 9 }, (_, i) => ({ n: String(i + 10), title: "t" })),
  ]);
  assert.equal(out.length, 8);
  assert.deepEqual(out[0], { n: "1", title: "a b  c d" });
  assert.equal(out[1].n, "2");
  assert.equal(out[1].title.length, 60);
  assert.deepEqual(svc.cleanProblems(undefined), []);
});
