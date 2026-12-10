/** [workstream F] feedback: callback parsing, keyboard rows, reactions, store (owner-only, idempotent), recheck request, metric, worker wiring. Fakes only. */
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
import { AiGuest, GUEST_TEXT } from "../dist/ai/ai-guest.js";
import { AiGuard } from "../dist/ai/domain/guard.js";
import {
  FB_TEXT,
  applyReaction,
  feedbackRow,
  handleFeedbackCallback,
  isFeedbackRow,
  parseFbData,
  qualityMetrics,
  reactionSentiment,
  reasonRows,
  replaceFeedbackRows,
  summarizeFeedback,
  withFeedbackRow,
} from "../dist/ai/ai-feedback.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
const J = "123e4567-e89b-12d3-a456-426614174000";
const em = (e) => ({ type: "emoji", emoji: e });

// ───────── pure ─────────
test("parseFbData: qat'iy uuid + ma'lum kod; yaroqsizlari null; callback_data <= 64 bayt", () => {
  assert.deepEqual(parseFbData(`fb:${J}:u`), { jobId: J, action: "up" });
  assert.deepEqual(parseFbData(`fb:${J}:d`), { jobId: J, action: "down" });
  assert.deepEqual(parseFbData(`fb:${J}:w`), { jobId: J, action: "wrong" });
  for (const bad of [
    "fb:",
    "fb:xyz:u",
    `fb:${J}`,
    `fb:${J}:`,
    `fb:${J}:x`,
    `fb:${J}:uu`,
    `fb:${J}:U`,
    `fb:${J}:u:1`,
    `ai:${J}:u`,
    `fb:../../etc:u`,
    `fb:${J}:u\n`,
  ])
    assert.equal(parseFbData(bad), null, JSON.stringify(bad));
  for (const r of [feedbackRow(J), ...reasonRows(J)].flat())
    if (r.callback_data) assert.ok(Buffer.byteLength(r.callback_data) <= 64);
});

test("klaviatura: feedback qatori mavjud qatorlarni o'zgartirmaydi; replace faqat o'zimizniki", () => {
  const base = {
    inline_keyboard: [
      [{ text: "📚 Batafsil", callback_data: `bf:${J}` }],
      [{ text: "🎯 Mashq", callback_data: `qz:${J}` }],
    ],
  };
  const k = withFeedbackRow(base, J, "uid1", "tbot_x");
  assert.equal(k.inline_keyboard.length, 3);
  assert.deepEqual(k.inline_keyboard.slice(0, 2), base.inline_keyboard);
  const row = k.inline_keyboard[2];
  assert.deepEqual(
    row.slice(0, 2).map((b) => b.text),
    ["👍", "👎"],
  );
  assert.ok(row[2].url.startsWith("https://t.me/share/url?url="));
  assert.equal(isFeedbackRow(row), true);
  assert.equal(isFeedbackRow(base.inline_keyboard[0]), false);
  const r = replaceFeedbackRows(k, reasonRows(J));
  assert.equal(r.inline_keyboard.length, 4, "2 asl qator + 2 sabab qatori");
  assert.deepEqual(r.inline_keyboard.slice(0, 2), base.inline_keyboard);
  assert.deepEqual(
    reasonRows(J)
      .flat()
      .map((b) => b.text),
    ["Noto'g'ri javob", "Tushunarsiz", "Format buziq", "Boshqa"],
  );
  assert.equal(withFeedbackRow(undefined, J).inline_keyboard.length, 1);
});

test("reactionSentiment: ❤ 👍 🔥 -> up; 👎 💩 -> down; aralash/noma'lum/olib tashlash -> null", () => {
  assert.equal(reactionSentiment([em("👍")], []), "up");
  assert.equal(reactionSentiment([em("❤️")], []), "up", "VS16 variant");
  assert.equal(reactionSentiment([em("🔥")], []), "up");
  assert.equal(reactionSentiment([em("👎")], []), "down");
  assert.equal(reactionSentiment([em("💩")], []), "down");
  assert.equal(reactionSentiment([em("👍"), em("👎")], []), null, "aralash");
  assert.equal(reactionSentiment([em("🤔")], []), null, "xaritada yo'q");
  assert.equal(reactionSentiment([], [em("👍")]), null, "reaksiya olib tashlandi");
  assert.equal(reactionSentiment([em("👍")], [em("👍")]), null, "yangi qo'shilmadi");
  assert.equal(
    reactionSentiment([em("👍"), em("👎")], [em("👍")]),
    "down",
    "faqat qo'shilgani hisobga olinadi",
  );
  assert.equal(
    reactionSentiment([{ type: "custom_emoji", custom_emoji_id: "1" }, { type: "paid" }], []),
    null,
  );
  assert.equal(reactionSentiment("x", null), null);
});

test("summarizeFeedback: 7 kunlik oyna, 👍 ulushi, top sabablar (bo'sh -> null)", () => {
  const now = 10 * 86_400_000;
  const rows = [
    { rating: "up", reason: null, createdAt: now - 1000 },
    { rating: "up", reason: null, createdAt: new Date(now - 86_400_000) },
    { rating: "down", reason: "wrong", createdAt: now - 2000 },
    { rating: "down", reason: "wrong", createdAt: now - 3000 },
    { rating: "down", reason: "format", createdAt: now - 4000 },
    { rating: "down", reason: null, createdAt: now - 5000 },
    { rating: "down", reason: "wrong", createdAt: now - 8 * 86_400_000 }, // oynadan tashqari
  ];
  const s = summarizeFeedback(rows, now, 7);
  assert.deepEqual([s.total, s.up, s.down], [6, 2, 4]);
  assert.ok(Math.abs(s.upShare - 2 / 6) < 1e-9);
  assert.deepEqual(s.topReasons, [
    { reason: "wrong", count: 2 },
    { reason: "format", count: 1 },
  ]);
  const e = summarizeFeedback([], now);
  assert.deepEqual([e.total, e.upShare, e.topReasons], [0, null, []]);
});

// ───────── DB ─────────
let dir, prisma, svc, sent, calls;
beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aifb-"));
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

const tg = 940000;
const mkUser = (n) =>
  prisma.user.upsert({
    where: { telegramId: String(tg + n) },
    create: { telegramId: String(tg + n), fullName: "FB " + n },
    update: {},
  });
const mkJob = (user, over = {}, meta = {}) =>
  prisma.aiJob.create({
    data: {
      userId: user.id,
      kind: "image_solve",
      status: "done",
      costUsd: 0.05,
      createdAt: new Date(),
      finishedAt: new Date(),
      meta: JSON.stringify({ solution: "S", statement: "x+1=3", chatId: tg, ...meta }),
      ...over,
    },
  });
const fresh = async () => {
  await prisma.aiFeedback.deleteMany({});
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true } });
  sent = [];
  calls = [];
  let mid = 700;
  svc.sendRich = async (chat, md, reply, markup) => (
    sent.push({ t: "rich", chat, md, reply, markup }),
    ++mid
  );
  svc.sendText = async (chat, txt) => sent.push({ t: "text", chat, txt });
  svc.sendDraft = async () => {};
  svc.tgCall = async (method, body) => (calls.push({ method, body }), { ok: true });
};
const press = (n, jobId, code, extra = {}) =>
  svc.handleCallback({
    from: { id: tg + n },
    chatId: tg + n,
    messageId: 9,
    data: `fb:${jobId}:${code}`,
    ...extra,
  });
const row = (jobId, userId) =>
  prisma.aiFeedback.findUnique({ where: { jobId_userId: { jobId, userId } } });

test(
  "👍: yoziladi, takror bosish no-op (dublikat xabari), faqat klaviatura o'zgaradi (matn emas)",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(1);
    const j = await mkJob(u);
    const bf = [{ text: "📚 Batafsil", callback_data: `bf:${j.id}` }];
    const r1 = await press(1, j.id, "u", {
      replyMarkup: withFeedbackRow({ inline_keyboard: [bf] }, j.id, u.id),
    });
    assert.equal(r1.toast, FB_TEXT.thanksUp);
    assert.equal(r1.edit, undefined, "yechim matni o'zgarmaydi");
    assert.deepEqual(r1.markup.inline_keyboard[0], bf, "Batafsil qatori saqlandi");
    assert.equal(r1.markup.inline_keyboard.length, 2);
    assert.ok(r1.markup.inline_keyboard[1][0].url, "faqat Ulashish qoldi");
    assert.equal((await row(j.id, u.id)).rating, "up");
    const r2 = await press(1, j.id, "u");
    assert.equal(r2.toast, FB_TEXT.dup);
    assert.equal(await prisma.aiFeedback.count(), 1, "bitta qator");
  },
);

test(
  "👎 -> sabab tugmalari; 'Noto'g'ri javob' qayta tekshiruv so'rovini yozadi (bir marta)",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(2);
    const j = await mkJob(u);
    const d = await press(2, j.id, "d");
    assert.equal(d.toast, FB_TEXT.askReason);
    assert.deepEqual(
      d.markup.inline_keyboard
        .flat()
        .map((b) => b.callback_data)
        .filter((c) => c.startsWith("fb:")),
      ["w", "c", "f", "o"].map((c) => `fb:${j.id}:${c}`),
    );
    let f = await row(j.id, u.id);
    assert.deepEqual(
      [f.rating, f.reason, f.recheckStatus],
      ["down", null, null],
      "sababsiz 👎 qayta tekshiruv so'ramaydi",
    );
    const w = await press(2, j.id, "w");
    assert.equal(w.toast, FB_TEXT.thanksWrong);
    f = await row(j.id, u.id);
    assert.deepEqual([f.reason, f.recheckStatus], ["wrong", "requested"]);
    const again = await press(2, j.id, "w");
    assert.equal(again.toast, FB_TEXT.dup);
    // jarayon tugagan so'rov qayta ochilmaydi
    await prisma.aiFeedback.update({
      where: { jobId_userId: { jobId: j.id, userId: u.id } },
      data: { recheckStatus: "done" },
    });
    await press(2, j.id, "c");
    await press(2, j.id, "w");
    assert.equal((await row(j.id, u.id)).recheckStatus, "done");
  },
);

test(
  "boshqa sabab tanlansa so'rov bekor bo'ladi; 👍 ga o'tish so'rov va sababni tozalaydi",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(3);
    const j = await mkJob(u);
    await press(3, j.id, "d");
    await press(3, j.id, "w");
    assert.equal((await row(j.id, u.id)).recheckStatus, "requested");
    await press(3, j.id, "f");
    let f = await row(j.id, u.id);
    assert.deepEqual([f.reason, f.recheckStatus], ["format", null]);
    await press(3, j.id, "w");
    const sw = await press(3, j.id, "u");
    assert.equal(sw.toast, FB_TEXT.thanksUp);
    f = await row(j.id, u.id);
    assert.deepEqual([f.rating, f.reason, f.recheckStatus], ["up", null, null]);
  },
);

test(
  "salbiy: begona ish, mavjud bo'lmagan ish, yaroqsiz data, sababsiz sabab, tugallanmagan/boshqa turdagi ish",
  { skip },
  async () => {
    await fresh();
    const owner = await mkUser(4);
    const other = await mkUser(5);
    const j = await mkJob(owner);
    assert.equal((await press(5, j.id, "u")).toast, FB_TEXT.gone, "egasi emas");
    assert.equal(await prisma.aiFeedback.count(), 0);
    assert.equal((await press(4, "123e4567-e89b-12d3-a456-426614174999", "u")).toast, FB_TEXT.gone);
    assert.equal(
      (await svc.handleCallback({ from: { id: tg + 4 }, data: "fb:garbage" })).toast,
      FB_TEXT.unknown,
    );
    assert.equal((await press(4, j.id, "x")).toast, FB_TEXT.unknown);
    assert.equal((await press(4, j.id, "w")).toast, FB_TEXT.needDown, "avval 👎");
    const running = await mkJob(owner, { status: "running" });
    assert.equal((await press(4, running.id, "u")).toast, FB_TEXT.gone);
    const explain = await mkJob(owner, { kind: "explain" });
    assert.equal((await press(4, explain.id, "u")).toast, FB_TEXT.gone);
    const stranger = await handleFeedbackCallback(prisma, { id: 1 }, `fb:${j.id}:u`);
    assert.equal(stranger.toast, FB_TEXT.gone, "foydalanuvchi yozuvi yo'q");
    assert.equal(await prisma.aiFeedback.count(), 0);
    void other;
  },
);

test("bir vaqtdagi bir xil bosishlar — bitta qator", { skip }, async () => {
  await fresh();
  const u = await mkUser(6);
  const j = await mkJob(u);
  await Promise.all([press(6, j.id, "u"), press(6, j.id, "u"), press(6, j.id, "u")]);
  assert.equal(await prisma.aiFeedback.count(), 1);
});

test(
  "klaviatura yo'q (replyMarkup kelmadi): qisqa yechim uchun Batafsil/Mashq qatorlari ishdan tiklanadi",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(7);
    const j = await mkJob(u, {}, { style: "short" });
    const r = await press(7, j.id, "u");
    const datas = r.markup.inline_keyboard.flat().map((b) => b.callback_data ?? "url");
    assert.ok(
      datas.includes(`bf:${j.id}`) &&
        datas.some((d) => String(d).startsWith("qz:")) &&
        datas.includes("url"),
    );
    const full = await mkJob(u, {}, { style: "full" });
    const r2 = await press(7, full.id, "u");
    assert.ok(
      !r2.markup.inline_keyboard
        .flat()
        .some((b) => String(b.callback_data ?? "").startsWith("bf:")),
      "full uslubda Batafsil yo'q",
    );
  },
);

test(
  "reaksiya: natija xabari bo'yicha ish topiladi; ❤ -> up, 💩 -> down; noma'lum xabar/begona/aralash e'tiborsiz",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(8);
    const other = await mkUser(9);
    const j = await mkJob(u, {}, { resultMsgId: 321 });
    const noMsg = await mkJob(u, {}, {});
    const base = { telegramId: String(tg + 8), chatId: tg, messageId: 321, oldReaction: [] };
    assert.equal(await applyReaction(prisma, { ...base, newReaction: [em("❤️")] }), "recorded");
    let f = await row(j.id, u.id);
    assert.deepEqual([f.rating, f.source, f.reason], ["up", "reaction", null]);
    assert.equal(await applyReaction(prisma, { ...base, newReaction: [em("🔥")] }), "duplicate");
    assert.equal(
      await applyReaction(prisma, { ...base, newReaction: [em("💩")] }),
      "recorded",
      "fikr o'zgardi",
    );
    f = await row(j.id, u.id);
    assert.equal(f.rating, "down");
    assert.equal(f.recheckStatus, null, "reaksiya qayta tekshiruv so'ramaydi");
    assert.equal(
      await applyReaction(prisma, { ...base, messageId: 999, newReaction: [em("👍")] }),
      "ignored",
      "xabar id yo'q",
    );
    assert.equal(
      await applyReaction(prisma, { ...base, telegramId: String(tg + 9), newReaction: [em("👍")] }),
      "ignored",
      "begona foydalanuvchi",
    );
    assert.equal(
      await applyReaction(prisma, { ...base, chatId: tg + 1, newReaction: [em("👍")] }),
      "ignored",
      "boshqa chat",
    );
    assert.equal(
      await applyReaction(prisma, { ...base, newReaction: [em("👍"), em("👎")] }),
      "ignored",
    );
    assert.equal(
      await applyReaction(prisma, { ...base, messageId: 1.5, newReaction: [em("👍")] }),
      "ignored",
    );
    assert.equal(
      await applyReaction(prisma, { ...base, telegramId: "no-such", newReaction: [em("👍")] }),
      "ignored",
    );
    assert.equal(await prisma.aiFeedback.count({ where: { jobId: noMsg.id } }), 0);
    void other;
  },
);

test(
  "qualityMetrics: 7 kun, 👍 ulushi, top sabablar, qayta tekshiruv sanoqlari",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(10);
    const mk = async (rating, reason, extra = {}) => {
      const j = await mkJob(u);
      await prisma.aiFeedback.create({
        data: { jobId: j.id, userId: u.id, rating, reason, ...extra },
      });
    };
    await mk("up", null);
    await mk("up", null);
    await mk("down", "wrong", { recheckStatus: "requested" });
    await mk("down", "format");
    await mk("down", "wrong", {
      recheckStatus: "done",
      createdAt: new Date(Date.now() - 20 * 86_400_000),
    }); // eski
    const m = await qualityMetrics(prisma, new Date());
    assert.deepEqual([m.up, m.down, m.total], [2, 2, 4]);
    assert.equal(m.upShare, 0.5);
    assert.deepEqual(m.topReasons, [
      { reason: "format", count: 1 },
      { reason: "wrong", count: 1 },
    ]);
    assert.deepEqual(m.recheck, { requested: 1, done: 1 });
  },
);

test(
  "worker: har yechim ostida 👍/👎/📤 qatori; Batafsil/Mashq saqlanadi; xabar id meta'ga yoziladi; oddiy nusxada watermark YO'Q",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(11);
    await svc.handleRequest({
      from: { id: tg + 11, first_name: "A" },
      chatId: tg + 11,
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
    const j = await prisma.aiJob.findFirst({ where: { userId: u.id } });
    assert.equal(j.status, "done");
    const kb = sent[0].markup.inline_keyboard;
    assert.equal(kb[0][0].callback_data, `bf:${j.id}`);
    assert.ok(String(kb[1][0].callback_data).startsWith("qz:"));
    assert.deepEqual(
      kb[2].slice(0, 2).map((b) => b.callback_data),
      [`fb:${j.id}:u`, `fb:${j.id}:d`],
    );
    assert.equal(new URL(kb[2][2].url).searchParams.get("url").endsWith(`start=ref_${u.id}`), true);
    assert.equal(JSON.parse(j.meta).resultMsgId, 701, "yuborilgan xabar id saqlandi");
    assert.ok(!/@OliyMatematikaTVbot/.test(sent[0].md), "shaxsiy yechimda watermark yo'q");
    assert.equal(sent[0].md, "## Yechim\n$$x=2$$");
    // 'full' uslubda ham 👍/👎 qatori bor
    await fresh();
    await svc.handleRequest({
      from: { id: tg + 11, first_name: "A" },
      chatId: tg + 11,
      messageId: 8,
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
    assert.equal(sent[0].markup.inline_keyboard.length, 1);
    assert.equal(sent[0].markup.inline_keyboard[0][0].text, "👍");
  },
);

test("guest javobi: watermark qo'shiladi (ulashilgan nusxa)", { skip }, async () => {
  await fresh();
  const answers = [];
  const queue = new AiQueueService(prisma);
  const guest = new AiGuest({
    prisma,
    queue,
    guard: new AiGuard({}),
    classifier: () => null,
    tg: async (m, b) => (answers.push({ m, b }), { ok: true }),
    botUsername: () => "tbot_x",
    waitMs: 2000,
    pollMs: 20,
  });
  const u = await mkUser(12);
  const j = await mkJob(u, { status: "queued" });
  const p = guest.finish("Q1", j.id, "uz_latn");
  setTimeout(() => guest.notifyDone(j.id, "Javob: **x=2**"), 30);
  await p;
  const a = answers.find((x) => x.m === "answerGuestQuery");
  assert.ok(a.b.result.input_message_content.message_text.endsWith("🤖 @tbot_x"));
  void GUEST_TEXT;
});
