/**
 * Characterization of the Telegram calls made by AiSolveService.handleStopUpdate, before they move behind a port.
 * Real SQLite copy of the e2e seed; Telegram (tgCall) is replaced by a recorder.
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
import { STOP_TEXT, draftIdOf } from "../dist/ai/ai-stop.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const skip = !existsSync(SEED_DB) && "seed DB yo'q";
let dir, prisma, queue, svc, tg;

beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aisolve-stoptg-"));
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

let uid = 0;
/** A user with one queued image job (quota not in play); returns the job row and the user's telegram id. */
const queuedPhotoJob = async () => {
  uid += 1;
  const telegramId = String(950000 + uid);
  const user = await prisma.user.create({ data: { telegramId, fullName: "S" + uid } });
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true } });
  const r = await queue.enqueue(
    user.id,
    "image_solve",
    { chatId: Number(telegramId), messageId: 7, kind: "photo", caption: "" },
    new Date(),
    { unlimited: true },
  );
  assert.equal(r.ok, true);
  const job = await prisma.aiJob.findUnique({ where: { id: r.jobId } });
  const img = svc.imagePath(job.id);
  mkdirSync(dirname(img), { recursive: true });
  writeFileSync(img, "x");
  return { job, telegramId: Number(telegramId), img };
};

test("handleStopUpdate: queued job stopped -> keyboard cleared on the pressed message, then the stop notice", async () => {
  tg = [];
  svc.tgCall = async (method, body) => {
    tg.push({ method, body });
    return { ok: true };
  };
  const { job, telegramId, img } = await queuedPhotoJob();
  svc.acks.set(job.id, telegramId, 4321);
  const o = await svc.handleStopUpdate({ chatId: telegramId, draftId: draftIdOf(job.id) });
  assert.equal(o.kind, "stopped");
  assert.deepEqual(tg, [
    {
      method: "editMessageReplyMarkup",
      body: { chat_id: telegramId, message_id: 4321, reply_markup: { inline_keyboard: [] } },
    },
    { method: "sendMessage", body: { chat_id: telegramId, text: STOP_TEXT.stopped } },
  ]);
  assert.equal(existsSync(img), false, "a queued job's picture is removed when it is stopped");
  assert.equal((await prisma.aiJob.findUnique({ where: { id: job.id } })).error, "stopped_by_user");
});

test("handleStopUpdate: no pressed message recorded -> no keyboard edit, only the notice", async () => {
  tg = [];
  svc.tgCall = async (method, body) => {
    tg.push({ method, body });
    return { ok: true };
  };
  const { job, telegramId } = await queuedPhotoJob();
  const o = await svc.handleStopUpdate({ chatId: telegramId, draftId: draftIdOf(job.id) });
  assert.equal(o.kind, "stopped");
  assert.deepEqual(tg, [
    { method: "sendMessage", body: { chat_id: telegramId, text: STOP_TEXT.stopped } },
  ]);
});

test("handleStopUpdate: a forum thread id is passed as message_thread_id on the notice", async () => {
  tg = [];
  svc.tgCall = async (method, body) => {
    tg.push({ method, body });
    return { ok: true };
  };
  const { job, telegramId } = await queuedPhotoJob();
  await svc.handleStopUpdate({ chatId: telegramId, draftId: draftIdOf(job.id), threadId: 77 });
  const notice = tg.find((c) => c.method === "sendMessage");
  assert.equal(notice.body.message_thread_id, 77);
  assert.equal(notice.body.text, STOP_TEXT.stopped);
});

test("handleStopUpdate: nothing stopped (unknown draft) -> no Telegram call at all", async () => {
  tg = [];
  svc.tgCall = async (method, body) => {
    tg.push({ method, body });
    return { ok: true };
  };
  const { telegramId } = await queuedPhotoJob();
  const o = await svc.handleStopUpdate({ chatId: telegramId, draftId: 1 });
  assert.notEqual(o.kind, "stopped");
  assert.equal(tg.length, 0);
});
