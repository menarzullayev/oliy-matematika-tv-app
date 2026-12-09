/** [workstream U] "To'xtatish": registry, guard, stop decision (real SQLite) and the service flow (fake pipeline/Telegram). */
import { test, beforeAll, afterAll } from "vitest";
import assert from "node:assert";
import { copyFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "../prisma/client-options.cjs";
import { AiQueueService } from "../dist/ai/ai-queue.service.js";
import { AiSolveService } from "../dist/ai/ai-solve.service.js";
import {
  StopRegistry,
  AckTracker,
  guardHost,
  stopJob,
  draftIdOf,
  parseStopData,
  stopData,
  stopKeyboard,
  draftCanStop,
  STOP_TEXT,
} from "../dist/ai/ai-stop.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
const UUID = "123e4567-e89b-12d3-a456-426614174000";

test("callback data: strict uuid only", () => {
  assert.equal(parseStopData(stopData(UUID)), UUID);
  assert.equal(parseStopData("stop:../../etc"), null);
  assert.equal(parseStopData("stop:" + UUID + "x"), null);
  assert.equal(parseStopData("bf:" + UUID), null);
  assert.equal(stopKeyboard(UUID).inline_keyboard[0][0].style, "danger");
  assert.equal(stopKeyboard(UUID).inline_keyboard[0][0].callback_data, "stop:" + UUID);
});

test("draftIdOf: non-zero, stable, differs per job", () => {
  assert.ok(draftIdOf(UUID) > 0);
  assert.equal(draftIdOf(UUID), draftIdOf(UUID));
  assert.notEqual(draftIdOf(UUID), draftIdOf("223e4567-e89b-12d3-a456-426614174000"));
  assert.ok(draftIdOf("00000000-0000-0000-0000-000000000000") > 0, "0 prefix still non-zero");
});

test("draftCanStop: on by default, AI_DRAFT_CAN_STOP=0 turns it off", () => {
  assert.equal(draftCanStop({}), true);
  assert.equal(draftCanStop({ AI_DRAFT_CAN_STOP: "0" }), false);
});

test("StopRegistry: request kills attached children; late attach fires immediately; clear forgets; detach works", () => {
  const r = new StopRegistry();
  let k1 = 0,
    k2 = 0;
  const d1 = r.attach("j", () => k1++);
  r.attach("j", () => k2++);
  d1();
  r.request("j");
  assert.equal(k1, 0, "detached killer not called");
  assert.equal(k2, 1);
  assert.equal(r.isStopped("j"), true);
  let late = 0;
  r.attach("j", () => late++);
  assert.equal(late, 1, "stop came first: kill at once");
  r.clear("j");
  assert.equal(r.isStopped("j"), false);
  assert.equal(r.isStopped("other"), false);
  const bad = new StopRegistry();
  bad.attach("x", () => {
    throw new Error("kill failed");
  });
  assert.doesNotThrow(() => bad.request("x"));
});

test("StopRegistry kills a REAL child process", async () => {
  const r = new StopRegistry();
  const child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"]);
  const closed = new Promise((res) => child.on("close", (code, sig) => res({ code, sig })));
  r.attach("real", () => child.kill("SIGKILL"));
  r.request("real");
  const out = await Promise.race([
    closed,
    new Promise((res) => setTimeout(() => res("timeout"), 5000)),
  ]);
  assert.notEqual(out, "timeout", "child must die");
});

test("AckTracker: take once; bounded", () => {
  const a = new AckTracker(2);
  a.set("a", 1, 10);
  a.set("b", 1, 11);
  a.set("c", 1, 12);
  assert.equal(a.take("a"), undefined, "oldest evicted");
  assert.deepEqual(a.take("c"), { chatId: 1, messageId: 12 });
  assert.equal(a.take("c"), undefined);
});

test("guardHost: after a stop sends and queue complete/fail are no-ops; before it everything passes", async () => {
  const log = [];
  const host = {
    tag: "h",
    sendText: async (t) => log.push("text:" + t),
    sendRich: async (t) => log.push("rich:" + t),
    runExplain: async () => "ran",
    queue: {
      complete: async () => log.push("complete"),
      fail: async () => log.push("fail"),
      config: async () => "cfg",
    },
  };
  let stopped = false;
  const g = guardHost(host, () => stopped);
  assert.equal(g.tag, "h");
  await g.sendText("a");
  await g.queue.complete();
  assert.equal(await g.runExplain(), "ran");
  assert.equal(await g.queue.config(), "cfg");
  stopped = true;
  await g.sendText("b");
  await g.sendRich("b");
  await g.queue.complete();
  await g.queue.fail();
  assert.equal(await g.runExplain(), "ran", "non-outbound calls still work");
  assert.deepEqual(log, ["text:a", "complete"]);
});

// ───────────── DB-backed ─────────────

let dir,
  prisma,
  queue,
  svc,
  sent,
  n = 0;
beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aistop-"));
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

const mkUser = async (tg) =>
  prisma.user.create({ data: { telegramId: String(tg), fullName: "U" + tg } });
const mkJob = async (
  userId,
  status = "queued",
  meta = { kind: "text", chatId: 1, messageId: 1, caption: "x^2=4" },
) =>
  prisma.aiJob.create({
    data: { userId, kind: "image_solve", status, meta: JSON.stringify(meta) },
  });
const fresh = async () => {
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true } });
  sent = [];
  svc.guard.reset();
  svc.sendRich = async (chat, md) => sent.push({ t: "rich", chat, md });
  svc.sendText = async (chat, txt) => sent.push({ t: "text", chat, txt });
  svc.sendDraft = async () => {};
  svc.tgCall = async (m, b) => (sent.push({ t: "tg", m, b }), { ok: true });
};

test(
  "stopJob: owner stops a running job -> failed + REFUNDED; second stop is a no-op",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(930000 + ++n);
    const j = await mkJob(u.id, "running");
    const reg = new StopRegistry();
    const before = (await queue.usage(u.id)).remainingFree;
    const o = await stopJob(prisma, reg, { telegramId: u.telegramId, jobId: j.id });
    assert.equal(o.kind, "stopped");
    assert.equal(o.wasQueued, false);
    const after = await prisma.aiJob.findUnique({ where: { id: j.id } });
    assert.equal(after.status, "failed");
    assert.equal(after.error, "stopped_by_user");
    assert.ok(after.finishedAt);
    assert.equal((await queue.usage(u.id)).remainingFree, before + 1, "attempt refunded");
    assert.equal(reg.isStopped(j.id), true);
    assert.equal(
      (await stopJob(prisma, reg, { telegramId: u.telegramId, jobId: j.id })).kind,
      "already_done",
    );
  },
);

test("stopJob: NON-OWNER is rejected and the job is untouched", { skip }, async () => {
  await fresh();
  const a = await mkUser(930000 + ++n);
  const b = await mkUser(930000 + ++n);
  const j = await mkJob(a.id, "running");
  const reg = new StopRegistry();
  assert.equal(
    (await stopJob(prisma, reg, { telegramId: b.telegramId, jobId: j.id })).kind,
    "not_owner",
  );
  assert.equal((await prisma.aiJob.findUnique({ where: { id: j.id } })).status, "running");
  assert.equal(reg.isStopped(j.id), false, "no kill for a foreign press");
  assert.equal(
    (await stopJob(prisma, reg, { telegramId: "999999999999", jobId: j.id })).kind,
    "not_found",
    "unknown user",
  );
  assert.equal(
    (
      await stopJob(prisma, reg, {
        telegramId: a.telegramId,
        jobId: "00000000-0000-0000-0000-000000000000",
      })
    ).kind,
    "not_found",
  );
  assert.equal(
    (await stopJob(prisma, reg, { telegramId: a.telegramId })).kind,
    "not_found",
    "neither job nor draft",
  );
});

test("stopJob: after done (or failed/awaiting) = no-op, status unchanged", { skip }, async () => {
  await fresh();
  const u = await mkUser(930000 + ++n);
  const reg = new StopRegistry();
  for (const st of ["done", "failed", "awaiting"]) {
    const j = await mkJob(u.id, st);
    assert.equal(
      (await stopJob(prisma, reg, { telegramId: u.telegramId, jobId: j.id })).kind,
      "already_done",
      st,
    );
    assert.equal((await prisma.aiJob.findUnique({ where: { id: j.id } })).status, st);
    assert.equal(reg.isStopped(j.id), false);
  }
});

test(
  "stopJob: queued job -> wasQueued; draft lookup matches only the OWNER's active job",
  { skip },
  async () => {
    await fresh();
    const a = await mkUser(930000 + ++n);
    const b = await mkUser(930000 + ++n);
    const ja = await mkJob(a.id, "queued");
    const jb = await mkJob(b.id, "running");
    const reg = new StopRegistry();
    // b's chat sends a's draft id: must not touch a's job
    assert.equal(
      (await stopJob(prisma, reg, { telegramId: b.telegramId, draftId: draftIdOf(ja.id) })).kind,
      "not_found",
    );
    assert.equal((await prisma.aiJob.findUnique({ where: { id: ja.id } })).status, "queued");
    const o = await stopJob(prisma, reg, { telegramId: a.telegramId, draftId: draftIdOf(ja.id) });
    assert.equal(o.kind, "stopped");
    assert.equal(o.wasQueued, true);
    // a finished job's draft id no longer matches anything
    assert.equal(
      (await stopJob(prisma, reg, { telegramId: a.telegramId, draftId: draftIdOf(ja.id) })).kind,
      "not_found",
    );
    assert.equal((await prisma.aiJob.findUnique({ where: { id: jb.id } })).status, "running");
  },
);

test("stopJob: two simultaneous stops -> exactly one 'stopped'", { skip }, async () => {
  await fresh();
  const u = await mkUser(930000 + ++n);
  const j = await mkJob(u.id, "running");
  const reg = new StopRegistry();
  const rs = await Promise.all(
    [1, 2, 3].map(() => stopJob(prisma, reg, { telegramId: u.telegramId, jobId: j.id })),
  );
  assert.equal(rs.filter((r) => r.kind === "stopped").length, 1);
});

test("button: stop callback toasts (owner / non-owner / done / garbage)", { skip }, async () => {
  await fresh();
  const a = await mkUser(930000 + ++n);
  const b = await mkUser(930000 + ++n);
  const j = await mkJob(a.id, "running");
  assert.equal(
    (await svc.handleCallback({ from: { id: Number(b.telegramId) }, data: stopData(j.id) })).toast,
    STOP_TEXT.notYours,
  );
  assert.equal((await prisma.aiJob.findUnique({ where: { id: j.id } })).status, "running");
  assert.equal(
    (await svc.handleCallback({ from: { id: 1 }, data: "stop:garbage" })).toast,
    "Noma'lum tugma",
  );
  const r = await svc.handleCallback({ from: { id: Number(a.telegramId) }, data: stopData(j.id) });
  assert.match(r.toast, /To'xtatildi, urinish qaytarildi/);
  assert.match(r.edit, /To'xtatildi, urinish qaytarildi/);
  const again = await svc.handleCallback({
    from: { id: Number(a.telegramId) },
    data: stopData(j.id),
  });
  assert.equal(again.toast, STOP_TEXT.alreadyDone);
  assert.equal(again.edit, undefined);
  const done = await mkJob(a.id, "done");
  assert.equal(
    (await svc.handleCallback({ from: { id: Number(a.telegramId) }, data: stopData(done.id) }))
      .toast,
    STOP_TEXT.alreadyDone,
  );
});

test(
  "handleRequest: accepted reply carries the stop keyboard; quota-denied carries Pro'ga o'tish (text unchanged)",
  { skip },
  async () => {
    await fresh();
    const id = 930500 + ++n;
    const out = {};
    const text = await svc.handleRequest(
      {
        from: { id, first_name: "A" },
        chatId: id,
        messageId: 5,
        kind: "text",
        caption: "x^2=4 ni yeching",
      },
      out,
    );
    assert.match(text, /Qabul qilindi/);
    const j = await prisma.aiJob.findFirst({ where: { user: { telegramId: String(id) } } });
    assert.equal(out.keyboard.inline_keyboard[0][0].callback_data, stopData(j.id));
    assert.equal(out.keyboard.inline_keyboard[0][0].style, "danger");
    out.onSent(77);
    assert.deepEqual(svc.acks.take(j.id), { chatId: id, messageId: 77 });
    // plain call (no out) still returns a string
    await prisma.aiJob.updateMany({ data: { status: "done" } });
    for (let i = 0; i < 3; i++) {
      svc.guard.reset();
      await svc.handleRequest({
        from: { id, first_name: "A" },
        chatId: id,
        messageId: 6,
        kind: "text",
        caption: "x^2=9 ni yeching",
      });
      await prisma.aiJob.updateMany({ data: { status: "done" } });
    }
    svc.guard.reset();
    const out2 = {};
    const denied = await svc.handleRequest(
      {
        from: { id, first_name: "A" },
        chatId: id,
        messageId: 7,
        kind: "text",
        caption: "x^2=16 ni yeching",
      },
      out2,
    );
    assert.match(denied, /limit/);
    assert.equal(out2.keyboard.inline_keyboard[0][0].callback_data, "pro:open");
    assert.equal("disabled" in out2.keyboard.inline_keyboard[0][0], false);
  },
);

test(
  "process: stop while running -> child killed path, NO result sent, job stays failed/refunded, provider health untouched",
  { skip },
  async () => {
    await fresh();
    const id = 930900 + ++n;
    await svc.handleRequest({
      from: { id, first_name: "A" },
      chatId: id,
      messageId: 5,
      kind: "text",
      caption: "x^2=4 ni yeching",
    });
    const job = await svc.claim();
    let release;
    const gate = new Promise((r) => (release = r));
    svc.runPipeline = async () => {
      await gate; // the "python" is still running until the stop kills it
      return { status: "error", error: "pipeline rc=null" };
    };
    const p = svc.process(job);
    await new Promise((r) => setTimeout(r, 30));
    const o = await svc.handleStopUpdate({ chatId: id, draftId: draftIdOf(job.id) });
    assert.equal(o.kind, "stopped");
    release();
    await p;
    const j = await prisma.aiJob.findUnique({ where: { id: job.id } });
    assert.equal(j.status, "failed");
    assert.equal(j.error, "stopped_by_user", "queue.fail must not overwrite the stop reason");
    assert.equal(
      sent.filter((s) => s.t === "rich" || s.t === "text").length,
      0,
      "no result / no 'Kechirasiz' after a stop",
    );
    assert.ok(
      sent.some(
        (s) =>
          s.t === "tg" && s.m === "sendMessage" && /To'xtatildi, urinish qaytarildi/.test(s.b.text),
      ),
      "user told: stopped, attempt returned",
    );
    assert.equal((await queue.usage(j.userId)).remainingFree, 3);
    assert.equal(svc.stops.isStopped(job.id), false, "context cleared at the end");
  },
);

test("process: stop-update for someone else's chat does not stop my job", { skip }, async () => {
  await fresh();
  const idA = 931100 + ++n;
  const idB = 931100 + ++n;
  await svc.handleRequest({
    from: { id: idA, first_name: "A" },
    chatId: idA,
    messageId: 5,
    kind: "text",
    caption: "x^2=4 ni yeching",
  });
  const job = await svc.claim();
  const o = await svc.handleStopUpdate({ chatId: idB, draftId: draftIdOf(job.id) });
  assert.equal(o.kind, "not_found");
  assert.equal((await prisma.aiJob.findUnique({ where: { id: job.id } })).status, "running");
});

test(
  "process: normal completion still works and the accepted message loses its stop button",
  { skip },
  async () => {
    await fresh();
    const id = 931300 + ++n;
    const out = {};
    await svc.handleRequest(
      {
        from: { id, first_name: "A" },
        chatId: id,
        messageId: 5,
        kind: "text",
        caption: "x^2=4 ni yeching",
      },
      out,
    );
    out.onSent(55);
    svc.runPipeline = async () => ({
      status: "solved",
      message: "x=±2",
      verified: true,
      cost_usd: 0.05,
    });
    await svc.tick();
    await new Promise((r) => setTimeout(r, 80));
    const j = await prisma.aiJob.findFirst({ where: { user: { telegramId: String(id) } } });
    assert.equal(j.status, "done");
    assert.ok(sent.some((s) => s.t === "rich"));
    const edit = sent.find((s) => s.t === "tg" && s.m === "editMessageReplyMarkup");
    assert.deepEqual(edit.b, {
      chat_id: id,
      message_id: 55,
      reply_markup: { inline_keyboard: [] },
    });
    // pressing the stale button afterwards is a harmless no-op
    assert.equal(
      (await svc.handleCallback({ from: { id }, data: stopData(j.id) })).toast,
      STOP_TEXT.alreadyDone,
    );
    assert.equal((await prisma.aiJob.findUnique({ where: { id: j.id } })).status, "done");
  },
);

test(
  "sendDraft: can_stop is sent; if Telegram rejects it -> retried once without it and not asked again",
  { skip },
  async () => {
    const old = process.env.BOT_TOKEN;
    process.env.BOT_TOKEN = "t";
    try {
      const s = new AiSolveService(prisma, queue);
      const calls = [];
      let reject = false;
      s.tgRaw = async (m, b) => {
        calls.push(b);
        return reject && b.can_stop
          ? { ok: false, description: "Bad Request: unknown parameter can_stop" }
          : { ok: true };
      };
      await s.sendDraft(1, 5, "t", true);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].can_stop, true);
      assert.equal("message_thread_id" in calls[0], false, "progress draft stays in the main chat");
      reject = true;
      calls.length = 0;
      await s.sendDraft(1, 5, "t", true);
      assert.deepEqual(
        calls.map((c) => !!c.can_stop),
        [true, false],
      );
      calls.length = 0;
      await s.sendDraft(1, 5, "t", true);
      assert.deepEqual(
        calls.map((c) => !!c.can_stop),
        [false],
        "rejection remembered",
      );
      calls.length = 0;
      await s.sendDraft(1, 5, "t");
      assert.equal("can_stop" in calls[0], false, "no stop for Batafsil drafts (canStop false)");
    } finally {
      if (old === undefined) delete process.env.BOT_TOKEN;
      else process.env.BOT_TOKEN = old;
    }
  },
);
