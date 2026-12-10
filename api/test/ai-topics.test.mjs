/** [workstream U] subject topics in the private chat: pure helpers, TopicService (real SQLite, fake Telegram) and delivery through the service. */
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
  SUBJECTS,
  TOPIC_TITLES,
  normalizeSubject,
  detectSubject,
  pickSubject,
  withThread,
  isThreadGone,
} from "../dist/ai/domain/topics.js";
import { TopicService } from "../dist/ai/application/topics.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";

test("5 fixed topics with Uzbek titles", () => {
  assert.deepEqual(SUBJECTS, ["math", "physics", "chemistry", "biology", "other"]);
  assert.deepEqual(Object.values(TOPIC_TITLES), [
    "Matematika",
    "Fizika",
    "Kimyo",
    "Biologiya",
    "Boshqa",
  ]);
});

test("normalizeSubject: router/scan values; informatics -> other; none/garbage -> no evidence", () => {
  assert.equal(normalizeSubject("math"), "math");
  assert.equal(normalizeSubject(" Physics "), "physics");
  assert.equal(normalizeSubject("informatics"), "other");
  assert.equal(normalizeSubject("other"), "other");
  assert.equal(normalizeSubject("Kimyo"), "chemistry");
  assert.equal(normalizeSubject("none"), undefined);
  assert.equal(normalizeSubject("astrology"), undefined);
  assert.equal(normalizeSubject(42), undefined);
  assert.equal(normalizeSubject(undefined), undefined);
});

test("detectSubject: uz + ru keywords; no evidence -> undefined", () => {
  assert.equal(detectSubject("Fotosintez nima?"), "biology");
  assert.equal(detectSubject("Что такое фотосинтез"), "biology");
  assert.equal(detectSubject("Reaksiya tenglamasini tenglang: H2SO4 + NaOH"), "chemistry");
  assert.equal(detectSubject("Jism tezlanishi 2 m/s^2, kuch topilsin"), "physics");
  assert.equal(detectSubject("x^2-5x+6=0 tenglamani yeching"), "math");
  assert.equal(detectSubject("uchburchak yuzi"), "math");
  assert.equal(detectSubject("salom"), undefined);
  assert.equal(detectSubject(""), undefined);
});

test("pickSubject: router > scan > keywords > intent default", () => {
  assert.equal(
    pickSubject({ routerSubject: "physics", scanSubject: "math", text: "tenglama" }),
    "physics",
  );
  assert.equal(pickSubject({ scanSubject: "chemistry", text: "tenglama" }), "chemistry");
  assert.equal(pickSubject({ routerSubject: "none", text: "fotosintez" }), "biology");
  assert.equal(pickSubject({ text: "12+5", intent: "solve" }), "math");
  assert.equal(pickSubject({ text: "nimadir", intent: "explain" }), "other");
});

test("withThread: results get message_thread_id (reply_parameters dropped); progress draft, edits and unknown methods untouched", () => {
  const b = { chat_id: 1, text: "x", reply_parameters: { message_id: 3 } };
  assert.deepEqual(withThread("sendRichMessage", b, 77), {
    chat_id: 1,
    text: "x",
    message_thread_id: 77,
  });
  assert.deepEqual(withThread("sendMessage", b, 77).message_thread_id, 77);
  assert.equal(withThread("sendMessageDraft", b, 77), b, "draft stays where the user is looking");
  assert.equal(withThread("editMessageReplyMarkup", b, 77), b);
  assert.equal(withThread("sendMessage", b, undefined), b, "no topic: untouched");
  assert.ok(b.reply_parameters, "input not mutated");
});

test("isThreadGone", () => {
  assert.equal(isThreadGone("Bad Request: message thread not found"), true);
  assert.equal(isThreadGone("Bad Request: TOPIC_ID_INVALID"), true);
  assert.equal(isThreadGone("Bad Request: topic deleted"), true);
  assert.equal(isThreadGone("Forbidden: bot was blocked by the user"), false);
  assert.equal(isThreadGone(undefined), false);
});

// ───────────── DB-backed ─────────────

let dir,
  prisma,
  n = 0;
beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aitopics-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  ensureAiSchema(raw);
  raw.close();
  prisma = new PrismaClient(prismaOptions("file:" + db.replace(/\\/g, "/")));
  process.env.AI_STORAGE_DIR = join(dir, "ai");
});
afterAll(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});
const ON = { enabled: () => true };
const mkUser = async () =>
  prisma.user.create({ data: { telegramId: String(940000 + ++n), fullName: "T" + n } });

/** Fake Telegram: createForumTopic hands out increasing thread ids; opts tune getMe / failures. */
const fakeTg = (o = {}) => {
  const calls = [];
  let next = 100;
  const fn = async (method, body) => {
    calls.push({ method, body });
    if (o.delay) await new Promise((r) => setTimeout(r, o.delay));
    if (method === "getMe")
      return {
        ok: true,
        result: o.hasTopics === undefined ? { id: 1 } : { id: 1, has_topics_enabled: o.hasTopics },
      };
    if (method === "createForumTopic")
      return o.createError
        ? { ok: false, description: o.createError }
        : { ok: true, result: { message_thread_id: ++next, name: body.name } };
    if (method === "deleteForumTopic") return { ok: true, result: true };
    return { ok: true };
  };
  fn.calls = calls;
  return fn;
};

test(
  "TopicService: first use creates, then reuses (one Telegram create per subject)",
  { skip },
  async () => {
    const u = await mkUser();
    const tg = fakeTg({ hasTopics: true });
    const t = new TopicService(prisma, tg, ON);
    const a = await t.threadFor(u.id, Number(u.telegramId), "math");
    assert.ok(a > 100);
    assert.equal(await t.threadFor(u.id, Number(u.telegramId), "math"), a);
    const p = await t.threadFor(u.id, Number(u.telegramId), "physics");
    assert.notEqual(p, a);
    const creates = tg.calls.filter((c) => c.method === "createForumTopic");
    assert.deepEqual(
      creates.map((c) => c.body.name),
      ["Matematika", "Fizika"],
    );
    assert.equal(await prisma.userTopic.count({ where: { userId: u.id } }), 2);
  },
);

test(
  "TopicService: CONCURRENT first use never duplicates (single create, one row, same thread for all)",
  { skip },
  async () => {
    const u = await mkUser();
    const tg = fakeTg({ hasTopics: true, delay: 20 });
    const t = new TopicService(prisma, tg, ON);
    const rs = await Promise.all(
      Array.from({ length: 12 }, () => t.threadFor(u.id, Number(u.telegramId), "chemistry")),
    );
    assert.equal(new Set(rs).size, 1);
    assert.equal(tg.calls.filter((c) => c.method === "createForumTopic").length, 1);
    assert.equal(
      await prisma.userTopic.count({ where: { userId: u.id, subject: "chemistry" } }),
      1,
    );
  },
);

test(
  "TopicService: another process wins the unique index -> its row is used and our duplicate topic is deleted",
  { skip },
  async () => {
    const u = await mkUser();
    const tg = fakeTg({ hasTopics: true });
    const racing = async (method, body) => {
      if (method === "createForumTopic")
        await prisma.userTopic.create({
          data: { userId: u.id, subject: "biology", threadId: 555 },
        }); // the other process commits meanwhile
      return tg(method, body);
    };
    const t = new TopicService(prisma, racing, ON);
    assert.equal(await t.threadFor(u.id, Number(u.telegramId), "biology"), 555);
    assert.equal(await prisma.userTopic.count({ where: { userId: u.id, subject: "biology" } }), 1);
    assert.ok(
      tg.calls.some((c) => c.method === "deleteForumTopic"),
      "the duplicate Telegram topic is removed",
    );
    await assert.rejects(
      prisma.userTopic.create({ data: { userId: u.id, subject: "biology", threadId: 556 } }),
      undefined,
      "unique index (user_id, subject)",
    );
  },
);

test(
  "TopicService: has_topics_enabled=false -> no create call at all, null (plain chat)",
  { skip },
  async () => {
    const u = await mkUser();
    const tg = fakeTg({ hasTopics: false });
    const t = new TopicService(prisma, tg, ON);
    assert.equal(await t.threadFor(u.id, Number(u.telegramId), "math"), null);
    assert.equal(tg.calls.filter((c) => c.method === "createForumTopic").length, 0);
  },
);

test(
  "TopicService: Telegram rejects createForumTopic -> null, remembered (no hammering), nothing stored",
  { skip },
  async () => {
    const u = await mkUser();
    const tg = fakeTg({ createError: "Bad Request: the chat is not a forum" });
    const t = new TopicService(prisma, tg, ON);
    assert.equal(await t.threadFor(u.id, Number(u.telegramId), "math"), null);
    assert.equal(await t.threadFor(u.id, Number(u.telegramId), "physics"), null);
    assert.equal(
      tg.calls.filter((c) => c.method === "createForumTopic").length,
      1,
      "second subject does not retry within the TTL",
    );
    assert.equal(await prisma.userTopic.count({ where: { userId: u.id } }), 0);
  },
);

test(
  "TopicService: getMe failing/unknown still tries; kill switch and thrown errors fall back silently; forget() recreates",
  { skip },
  async () => {
    const u = await mkUser();
    const t = new TopicService(prisma, fakeTg({}), ON);
    const th = await t.threadFor(u.id, Number(u.telegramId), "math");
    assert.ok(th, "has_topics_enabled unknown => try");
    await t.forget(u.id, "math", th);
    assert.equal(await prisma.userTopic.count({ where: { userId: u.id } }), 0);
    assert.ok(
      (await t.threadFor(u.id, Number(u.telegramId), "math")) !== th,
      "recreated after forget",
    );
    const off = new TopicService(prisma, fakeTg({ hasTopics: true }), { enabled: () => false });
    assert.equal(await off.threadFor(u.id, Number(u.telegramId), "physics"), null);
    const boom = new TopicService(
      prisma,
      async () => {
        throw new Error("network down");
      },
      ON,
    );
    assert.equal(await boom.threadFor(u.id, Number(u.telegramId), "other"), null);
  },
);

// ───────────── delivery through AiSolveService ─────────────

let svc, sent;
const setup = async () => {
  const queue = new AiQueueService(prisma);
  svc = new AiSolveService(prisma, queue);
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true } });
  sent = [];
  svc.guard.reset();
  svc.sendDraft = async () => {};
  svc.runScan = async () => ({
    status: "scan",
    problems: [{ n: "1", title: "bitta" }],
    cost_usd: 0,
  });
  return queue;
};
const withToken = async (fn) => {
  const old = process.env.BOT_TOKEN;
  const oldTopics = process.env.AI_TOPICS;
  process.env.BOT_TOKEN = "test-token";
  process.env.AI_TOPICS = "1"; // _ai-schema.mjs defaults it to 0 for the other suites
  try {
    await fn();
  } finally {
    if (oldTopics === undefined) delete process.env.AI_TOPICS;
    else process.env.AI_TOPICS = oldTopics;
    if (old === undefined) delete process.env.BOT_TOKEN;
    else process.env.BOT_TOKEN = old;
  }
};
const req = (id, caption, over = {}) => ({
  from: { id, first_name: "A" },
  chatId: id,
  messageId: 9,
  kind: "text",
  caption,
  ...over,
});

test(
  "delivery: the result goes into the SUBJECT topic; the progress draft does not; a second job reuses the topic",
  { skip },
  async () => {
    await withToken(async () => {
      await setup();
      const id = 941000 + ++n;
      const created = [];
      svc.tgRaw = async (method, body) => {
        sent.push({ method, body });
        if (method === "getMe") return { ok: true, result: { has_topics_enabled: true } };
        if (method === "createForumTopic")
          return (created.push(body.name), { ok: true, result: { message_thread_id: 321 } });
        return { ok: true };
      };
      svc.classifier = async () => ({ intent: "explain", confidence: 0.95, costUsd: 0 });
      await svc.handleRequest(req(id, "Fotosintezni tushuntirib bering"));
      svc.runExplain = async () => ({
        status: "ok",
        message: "Fotosintez - yorug'lik energiyasini kimyoviy energiyaga aylantirish.",
        cost_usd: 0.01,
      });
      await svc.tick();
      await new Promise((r) => setTimeout(r, 120));
      assert.deepEqual(created, ["Biologiya"]);
      const result = sent.find((s) => s.method === "sendRichMessage" || s.method === "sendMessage");
      assert.equal(result.body.message_thread_id, 321, "result delivered into the Biologiya topic");
      assert.equal("reply_parameters" in result.body, false);
      // second job, same subject: no new topic
      await prisma.aiJob.updateMany({ data: { status: "done" } });
      svc.guard.reset();
      await svc.handleRequest(req(id, "Fotosintezni yana tushuntirib bering"));
      await svc.tick();
      await new Promise((r) => setTimeout(r, 120));
      assert.equal(created.length, 1);
    });
  },
);

test(
  "delivery: topics unavailable (has_topics_enabled=false) -> plain chat, no thread, no error",
  { skip },
  async () => {
    await withToken(async () => {
      await setup();
      const id = 941000 + ++n;
      svc.tgRaw = async (method, body) => {
        sent.push({ method, body });
        return method === "getMe"
          ? { ok: true, result: { has_topics_enabled: false } }
          : { ok: true };
      };
      await svc.handleRequest(req(id, "x^2=4 ni yeching"));
      svc.runPipeline = async () => ({
        status: "solved",
        message: "x=±2",
        verified: true,
        cost_usd: 0.05,
      });
      await svc.tick();
      await new Promise((r) => setTimeout(r, 120));
      const result = sent.find((s) => s.method === "sendRichMessage");
      assert.ok(result, "result delivered");
      assert.equal("message_thread_id" in result.body, false);
      assert.equal(sent.filter((s) => s.method === "createForumTopic").length, 0);
      assert.equal(
        (await prisma.aiJob.findFirst({ where: { user: { telegramId: String(id) } } })).status,
        "done",
      );
    });
  },
);

test(
  "delivery: the user deleted the topic -> one plain-chat retry, row forgotten, job still done",
  { skip },
  async () => {
    await withToken(async () => {
      await setup();
      const id = 941000 + ++n;
      const user = await prisma.user.upsert({
        where: { telegramId: String(id) },
        create: { telegramId: String(id), fullName: "G" },
        update: {},
      });
      await prisma.userTopic.create({ data: { userId: user.id, subject: "math", threadId: 888 } });
      svc.tgRaw = async (method, body) => {
        sent.push({ method, body });
        if (method === "sendRichMessage" && body.message_thread_id === 888)
          return { ok: false, description: "Bad Request: message thread not found" };
        return { ok: true };
      };
      await svc.handleRequest(req(id, "x^2=4 ni yeching"));
      svc.runPipeline = async () => ({
        status: "solved",
        message: "x=±2",
        verified: true,
        cost_usd: 0.05,
      });
      await svc.tick();
      await new Promise((r) => setTimeout(r, 150));
      const rich = sent.filter((s) => s.method === "sendRichMessage");
      assert.equal(rich.length, 2, "tried the topic, then the plain chat");
      assert.equal(rich[0].body.message_thread_id, 888);
      assert.equal("message_thread_id" in rich[1].body, false);
      assert.equal(
        await prisma.userTopic.count({ where: { userId: user.id, subject: "math" } }),
        0,
        "dead topic forgotten",
      );
      assert.equal((await prisma.aiJob.findFirst({ where: { userId: user.id } })).status, "done");
    });
  },
);

test(
  "delivery: GUEST jobs never use topics (private delivery path untouched)",
  { skip },
  async () => {
    await withToken(async () => {
      await setup();
      const id = 941000 + ++n;
      svc.tgRaw = async (method, body) => {
        sent.push({ method, body });
        return method === "getMe"
          ? { ok: true, result: { has_topics_enabled: true } }
          : method === "createForumTopic"
            ? { ok: true, result: { message_thread_id: 9 } }
            : { ok: true };
      };
      await svc.handleRequest(req(id, "x^2=4 ni yeching"));
      await prisma.aiJob.updateMany({
        data: {
          meta: JSON.stringify({
            kind: "text",
            chatId: id,
            messageId: 9,
            caption: "x^2=4",
            intent: "solve",
            guest: true,
          }),
        },
      });
      svc.runPipeline = async () => ({
        status: "solved",
        message: "x=±2",
        verified: true,
        cost_usd: 0.05,
      });
      await svc.tick();
      await new Promise((r) => setTimeout(r, 120));
      assert.equal(sent.filter((s) => s.method === "createForumTopic").length, 0);
      assert.ok(
        sent
          .filter((s) => s.method === "sendRichMessage")
          .every((s) => !("message_thread_id" in s.body)),
      );
    });
  },
);

test(
  "delivery: scan subject drives the topic (photo of a physics task -> Fizika)",
  { skip },
  async () => {
    await withToken(async () => {
      await setup();
      const id = 941000 + ++n;
      const created = [];
      svc.tgRaw = async (method, body) => {
        sent.push({ method, body });
        if (method === "getMe") return { ok: true, result: { has_topics_enabled: true } };
        if (method === "createForumTopic")
          return (created.push(body.name), { ok: true, result: { message_thread_id: 77 } });
        return { ok: true };
      };
      svc.downloadFile = async (_f, dest) => (await import("node:fs")).writeFileSync(dest, "img");
      svc.runScan = async () => ({
        status: "scan",
        subject: "physics",
        problems: [{ n: "1", title: "t" }],
        cost_usd: 0,
      });
      await svc.handleRequest(req(id, "", { kind: "photo", fileId: "F" }));
      svc.runPipeline = async () => ({
        status: "solved",
        message: "F=ma",
        verified: true,
        cost_usd: 0.05,
        problem_statement: "jism",
      });
      await svc.tick();
      await new Promise((r) => setTimeout(r, 150));
      assert.ok(created.includes("Fizika"), "created: " + created.join(","));
      assert.equal(sent.find((s) => s.method === "sendRichMessage").body.message_thread_id, 77);
    });
  },
);
