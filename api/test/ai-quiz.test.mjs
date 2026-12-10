/** Practice ("Mashq"): pure helpers + AiSolveService.quiz on a real SQLite copy with fake worker/Telegram (no model, no network). */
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
  QZ_COUNT,
  QZ_DAILY_PER_USER,
  QZ_MAX_CONCURRENT,
  QZ_TEXT,
  QZ_TTL_MS,
  cleanExplanation,
  decidePractice,
  dedupeKey,
  guessSubjectTopic,
  latexToPlain,
  parseQzData,
  practiceUnits,
  toPollParams,
  validatePollItem,
  withPracticeButton,
} from "../dist/ai/application/quiz.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
const UUID = "123e4567-e89b-12d3-a456-426614174000";

// ───────── pure ─────────
test("parseQzData / withPracticeButton: qat'iy uuid; mavjud qatorlar o'zgarmaydi; callback_data <= 64 bayt", () => {
  assert.equal(parseQzData(`qz:${UUID}`), UUID);
  for (const bad of ["qz:", "qz:xyz", `qz:${UUID}:1`, `bf:${UUID}`, `qz:${UUID}x`, "qz:../../etc"])
    assert.equal(parseQzData(bad), null, bad);
  const kb = withPracticeButton(
    { inline_keyboard: [[{ text: "x", callback_data: "bf:1" }]] },
    UUID,
  );
  assert.equal(kb.inline_keyboard.length, 2);
  assert.equal(kb.inline_keyboard[0][0].callback_data, "bf:1");
  assert.equal(kb.inline_keyboard[1][0].callback_data, `qz:${UUID}`);
  assert.ok(Buffer.byteLength(kb.inline_keyboard[1][0].callback_data) <= 64);
  assert.equal(withPracticeButton(undefined, UUID).inline_keyboard.length, 1);
});

test("practiceUnits: bank bepul; 5 tagacha generatsiya = 1 ta; har 5 ta uchun +1; yaroqsiz kirish = 0", () => {
  assert.equal(practiceUnits(0), 0);
  for (const g of [1, 3, 5]) assert.equal(practiceUnits(g), 1, String(g));
  for (const g of [6, 10]) assert.equal(practiceUnits(g), 2, String(g));
  assert.equal(practiceUnits(11), 3);
  for (const bad of [-4, NaN, undefined, "x"]) assert.equal(practiceUnits(bad), 0, String(bad));
  assert.ok(QZ_COUNT <= 5, "bitta bosish 1 martadan ko'pga tushmasin");
});

const base = () => ({
  status: "done",
  createdAt: 1_000_000,
  meta: { statement: "x+1=3", solution: "s" },
  now: 1_000_000 + 60_000,
  userDayCount: 0,
  userRunning: 0,
  globalRunning: 0,
  bankAvailable: 0,
});
test("decidePractice: bank to'liq = bepul va band bo'lsa ham ishlaydi; bo'shliqni AI to'ldiradi; rad etish tartibi", () => {
  assert.deepEqual(decidePractice(base()), {
    act: "start",
    fromBank: 0,
    generate: QZ_COUNT,
    units: 1,
  });
  assert.deepEqual(decidePractice({ ...base(), bankAvailable: 10 }), {
    act: "start",
    fromBank: QZ_COUNT,
    generate: 0,
    units: 0,
  });
  assert.deepEqual(decidePractice({ ...base(), bankAvailable: 1 }), {
    act: "start",
    fromBank: 1,
    generate: QZ_COUNT - 1,
    units: 1,
  });
  assert.equal(
    decidePractice({ ...base(), bankAvailable: 10, globalRunning: 9, userRunning: 3 }).act,
    "start",
    "modelsiz yo'l yuklamaga qaramaydi",
  );
  const deny = (over, text) =>
    assert.deepEqual(decidePractice({ ...base(), ...over }), { act: "deny", toast: text });
  deny({ status: "failed" }, QZ_TEXT.missing);
  deny({ meta: {} }, QZ_TEXT.missing);
  deny({ now: 1_000_000 + QZ_TTL_MS + 1 }, QZ_TEXT.stale);
  deny({ meta: { statement: "t", qzState: "done" } }, QZ_TEXT.done);
  deny({ meta: { statement: "t", qzState: "running", qzAt: 1_000_000 + 30_000 } }, QZ_TEXT.running);
  assert.equal(
    decidePractice({ ...base(), meta: { statement: "t", qzState: "running", qzAt: 1 } }).act,
    "start",
    "eskirgan 'running' qayta ishga tushadi",
  );
  assert.equal(
    decidePractice({ ...base(), meta: { statement: "t", qzState: "failed" } }).act,
    "start",
  );
  deny({ userDayCount: QZ_DAILY_PER_USER }, QZ_TEXT.daily);
  deny({ userRunning: 1 }, QZ_TEXT.busy);
  deny({ globalRunning: QZ_MAX_CONCURRENT }, QZ_TEXT.busy);
});

const ok = () => ({
  stem: "x+3=9 bo'lsa, x nechaga teng?",
  options: ["6", "12", "3"],
  correctIds: [0],
  explanation: "9-3=6",
});
test("validatePollItem: Telegram cheklovlari va salbiy holatlar", () => {
  assert.deepEqual(validatePollItem(ok()), []);
  const has = (over, code) =>
    assert.ok(validatePollItem({ ...ok(), ...over }).includes(code), code);
  has({ options: ["6"] }, "option_count");
  has({ options: Array.from({ length: 11 }, (_, i) => String(i)) }, "option_count");
  has({ options: ["6", "x".repeat(101)] }, "option_too_long");
  has({ stem: "a".repeat(301) }, "stem_too_long");
  has({ stem: " " }, "stem_empty");
  has({ options: ["Ha", " ha ", "Yo'q"] }, "duplicate_options");
  has({ options: ["6", " ", "3"] }, "option_empty");
  has({ correctIds: [] }, "correct_invalid");
  has({ correctIds: [5] }, "correct_invalid");
  has({ correctIds: [0, 0] }, "correct_invalid");
  has({ correctIds: [0, 1, 2] }, "all_correct");
  has({ stem: String.raw`\frac{1}{2}` }, "stem_markup");
  has({ options: ["$6$", "2"] }, "option_markup");
  assert.deepEqual(validatePollItem({ ...ok(), options: ["x".repeat(100), "y"] }), []);
});

test("toPollParams: Bot API 9.6 quiz — correct_option_ids, allows_multiple_answers faqat ko'p javobda, izoh 200 gacha", () => {
  const one = toPollParams(7, ok());
  assert.equal(one.type, "quiz");
  assert.deepEqual(one.correct_option_ids, [0]);
  assert.equal(one.allows_multiple_answers, undefined);
  assert.equal(one.correct_option_id, undefined, "eski parametr yuborilmaydi");
  assert.deepEqual(one.options, [{ text: "6" }, { text: "12" }, { text: "3" }]);
  assert.equal(one.is_anonymous, true);
  const multi = toPollParams(7, { ...ok(), correctIds: [2, 0], explanation: "e".repeat(500) });
  assert.deepEqual(multi.correct_option_ids, [0, 2]);
  assert.equal(multi.allows_multiple_answers, true);
  assert.ok(multi.explanation.length <= 200);
  assert.equal(toPollParams(7, { ...ok(), explanation: "" }).explanation, undefined);
  assert.ok(cleanExplanation("1\n2\n3\n4\n5").split("\n").length <= 3);
});

test("latexToPlain: banktagi LaTeX poll uchun matnga aylanadi", () => {
  assert.equal(latexToPlain(String.raw`\( \dfrac{1}{5} + \dfrac{2}{5} \)`), "1/5 + 2/5");
  assert.equal(latexToPlain(String.raw`\(x^2 \leq 9\)`), "x² ≤ 9");
  assert.equal(latexToPlain(String.raw`\(\sqrt{16} \cdot 2\)`), "√(16) · 2");
  assert.equal(latexToPlain(String.raw`$\frac{a+b}{2}$`), "(a+b)/2");
  assert.ok(
    validatePollItem({ ...ok(), stem: latexToPlain(String.raw`\(\unknownmacro{3}\)`) }).includes(
      "stem_markup",
    ),
    "tanilmagan makro rad etiladi",
  );
});

test("dedupeKey / guessSubjectTopic", () => {
  assert.equal(dedupeKey("bank", "s", ["a"], "Q1"), "bank:Q1");
  assert.equal(dedupeKey("ai", "Stem  X", ["b", "a"]), dedupeKey("ai", "stem x", ["A", "B"]));
  assert.notEqual(dedupeKey("ai", "s1", ["a"]), dedupeKey("ai", "s2", ["a"]));
  assert.deepEqual(guessSubjectTopic("x^2 - 5x + 6 = 0"), {
    subject: "matematika",
    topic: "kvadrat tenglama",
    stem: "kvadrat",
  });
  assert.equal(guessSubjectTopic("∫ x dx").topic, "integral");
  assert.deepEqual(guessSubjectTopic("Salom dunyo"), {
    subject: "matematika",
    topic: null,
    stem: null,
  });
});

// ───────── DB ─────────
let dir, prisma, queue, svc, polls, texts, genCalls, genImpl;
beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aiqz-"));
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

const STATEMENT = "x^2 - 5x + 6 = 0";
const goodAi = (i) => ({
  stem: `x^2 - ${7 + i}x + ${12 + 4 * i} = 0 tenglamaning ildizlari yig'indisi?`,
  options: [String(7 + i), "1", "-3"],
  correct_indices: [0],
  explanation: "Viyet",
  verified: true,
});

const fresh = async (cfg = {}) => {
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true, ...cfg } });
  await prisma.practiceQuestion.deleteMany({});
  svc.quiz.lastSync = new Map();
  polls = [];
  texts = [];
  genCalls = [];
  genImpl = async (_s, _sol, n) => ({
    status: "ok",
    items: Array.from({ length: n }, (_, i) => goodAi(i)),
    cost_usd: 0.07,
    subject: "matematika",
    topic: "kvadrat tenglama",
  });
  svc.sendRich = async () => {};
  svc.sendText = async () => {};
  svc.sendDraft = async () => {};
  svc.tgCall = async (method, body) => {
    if (method === "sendPoll") polls.push(body);
    if (method === "sendMessage") texts.push(body.text);
    return { ok: true };
  };
  svc.quiz.runGenerate = async (...a) => (genCalls.push(a), genImpl(...a));
};
const tg = 940000;
const mkUser = (n) =>
  prisma.user.upsert({
    where: { telegramId: String(tg + n) },
    create: { telegramId: String(tg + n), fullName: "QZ " + n },
    update: {},
  });
const mkJob = (user, over = {}, meta = {}) =>
  prisma.aiJob.create({
    data: {
      userId: user.id,
      kind: "image_solve",
      status: "done",
      costUsd: 0.07,
      createdAt: new Date(),
      finishedAt: new Date(),
      meta: JSON.stringify({ solution: "## Yechim", statement: STATEMENT, ...meta }),
      ...over,
    },
  });
const burnPractice = async (user) => {
  for (let i = 0; i < 5; i++)
    await prisma.aiJob.create({
      data: {
        userId: user.id,
        kind: "practice",
        status: "done",
        costUsd: 0,
        createdAt: new Date(),
        finishedAt: new Date(),
      },
    });
};
const press = (n, job) =>
  svc.quiz.handleCallback({
    from: { id: tg + n },
    chatId: tg + n,
    messageId: 55,
    data: `qz:${job.id}`,
  });
const settled = async (id) => {
  for (let i = 0; i < 200; i++) {
    const j = await prisma.aiJob.findUnique({ where: { id } });
    // settled = the parent job left "running" AND the quota job (kind=practice) is closed too (it is completed right after qzState)
    if (
      JSON.parse(j.meta).qzState !== "running" &&
      (await prisma.aiJob.count({ where: { kind: "practice", status: "running" } })) === 0
    )
      return j;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("practice did not settle");
};

let bankSeq = 0;
/** One bank question: module "Matematika", topic "Kvadrat tenglamalar". */
async function addBank({
  content = String.raw`\( x^2 - 4 = 0 \) ildizi?`,
  options = [
    ["2", true],
    ["5", false],
    ["7", false],
  ],
  type = "single_choice",
  explanation = "x=±2",
} = {}) {
  const mod =
    (await prisma.module.findFirst({
      where: { translations: { some: { name: "Matematika-QZ" } } },
    })) ??
    (await prisma.module.create({
      data: { category: "school", translations: { create: { lang: "uz", name: "Matematika-QZ" } } },
    }));
  const topic =
    (await prisma.topic.findFirst({ where: { moduleId: mod.id } })) ??
    (await prisma.topic.create({
      data: {
        moduleId: mod.id,
        translations: { create: { lang: "uz", name: "Kvadrat tenglamalar" } },
      },
    }));
  const test =
    (await prisma.test.findFirst({ where: { moduleId: mod.id } })) ??
    (await prisma.test.create({
      data: { moduleId: mod.id, translations: { create: { lang: "uz", title: "QZ test" } } },
    }));
  return prisma.question.create({
    data: {
      testId: test.id,
      topicId: topic.id,
      type,
      order: ++bankSeq,
      translations: { create: { lang: "uz", content, explanation } },
      options: {
        create: options.map(([text, isCorrect], i) => ({
          isCorrect,
          order: i,
          translations: { create: { lang: "uz", text } },
        })),
      },
    },
  });
}
const clearBank = async () => {
  await prisma.question.deleteMany({
    where: { test: { translations: { some: { title: "QZ test" } } } },
  });
};

test(
  "worker: ixcham yechim ostida 'Batafsil' (birinchi qator) va 'Mashq' (ikkinchi qator) tugmalari",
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
    let markup;
    svc.sendRich = async (_c, _m, _r, mk) => (markup = mk);
    svc.runPipeline = async () => ({
      status: "solved",
      message: "## Yechim\n$$x=2$$",
      verified: true,
      cost_usd: 0.05,
      style: "short",
      problem_statement: "x+1=3",
      provider: "subscription",
    });
    await svc.tick();
    await new Promise((r) => setTimeout(r, 60));
    const j = await prisma.aiJob.findFirst({ where: { kind: "image_solve" } });
    assert.equal(markup.inline_keyboard[0][0].callback_data, `bf:${j.id}`);
    assert.equal(markup.inline_keyboard[1][0].callback_data, `qz:${j.id}`);
  },
);

test(
  "bank yetarli: modelsiz, kvotasiz; LaTeX matnga aylanadi; poll Bot API 9.6 shaklida; ikkinchi bosish rad",
  { skip },
  async () => {
    await fresh();
    await clearBank();
    for (let i = 0; i < 3; i++)
      await addBank({ content: String.raw`\( x^2 - ${4 + i} = 0 \) tenglama yechimi? ${i}` });
    const u = await mkUser(2);
    const job = await mkJob(u);
    const before = await queue.usage(u.id, new Date(), "practice");
    const r = await press(2, job);
    assert.equal(r.toast, QZ_TEXT.startedBank);
    const j = await settled(job.id);
    assert.equal(JSON.parse(j.meta).qzState, "done");
    assert.equal(genCalls.length, 0, "model chaqirilmadi");
    assert.equal(polls.length, 3);
    assert.equal(polls[0].type, "quiz");
    assert.deepEqual(polls[0].correct_option_ids, [0]);
    assert.ok(!polls[0].question.includes("\\"), polls[0].question);
    assert.equal(polls[0].explanation, "x=±2");
    assert.equal(
      await prisma.aiJob.count({ where: { kind: "practice" } }),
      0,
      "bank = kvota ishi yaratilmaydi",
    );
    assert.equal((await queue.usage(u.id, new Date(), "practice")).usedToday, before.usedToday);
    const rows = await prisma.practiceQuestion.findMany({ where: { source: "bank" } });
    assert.equal(rows.length, 3);
    assert.ok(rows.every((x) => x.verified && x.servedCount === 1));
    assert.deepEqual((await press(2, job)).toast, QZ_TEXT.done);
    assert.equal(polls.length, 3);
  },
);

test(
  "bank bo'shlig'ini AI to'ldiradi: faqat yetmagan soni generatsiya, tekshirilgan savollar saqlanadi, 1 ta kvota ishi",
  { skip },
  async () => {
    await fresh();
    await clearBank();
    await addBank();
    const u = await mkUser(3);
    const job = await mkJob(u);
    const before = await queue.usage(u.id, new Date(), "practice");
    assert.equal((await press(3, job)).toast, QZ_TEXT.started);
    const j = await settled(job.id);
    assert.equal(JSON.parse(j.meta).qzState, "done");
    assert.equal(genCalls.length, 1);
    assert.equal(genCalls[0][2], QZ_COUNT - 1, "faqat yetishmaydigan soni");
    assert.equal(polls.length, QZ_COUNT);
    const ai = await prisma.practiceQuestion.findMany({ where: { source: "ai" } });
    assert.equal(ai.length, QZ_COUNT - 1);
    assert.ok(ai.every((x) => x.verified === true));
    const pj = await prisma.aiJob.findMany({ where: { kind: "practice" } });
    assert.equal(pj.length, 1);
    assert.equal(pj[0].status, "done");
    assert.ok(Math.abs(pj[0].costUsd - 0.07) < 1e-9);
    assert.equal((await queue.usage(u.id, new Date(), "practice")).usedToday, before.usedToday + 1);
    // keyingi foydalanuvchi: endi hammasi saqlangan bankdan, model chaqirilmaydi
    const u2 = await mkUser(4);
    const job2 = await mkJob(u2);
    assert.equal((await press(4, job2)).toast, QZ_TEXT.startedBank);
    await settled(job2.id);
    assert.equal(genCalls.length, 1);
  },
);

test(
  "tasdiqlanmagan yoki yaroqsiz AI elementi hech qachon saqlanmaydi va yuborilmaydi",
  { skip },
  async () => {
    await fresh();
    await clearBank();
    genImpl = async () => ({
      status: "ok",
      cost_usd: 0.05,
      items: [
        { ...goodAi(0), verified: false },
        { ...goodAi(1), verified: undefined },
        { ...goodAi(2), options: ["a"] },
        { ...goodAi(3), options: ["1", "2", "x".repeat(101)] },
        goodAi(4),
      ],
    });
    const u = await mkUser(5);
    const job = await mkJob(u);
    await press(5, job);
    await settled(job.id);
    assert.equal(polls.length, 1);
    assert.equal(await prisma.practiceQuestion.count({ where: { source: "ai" } }), 1);
  },
);

test(
  "worker xatosi: hech narsa yuborilmaydi, urinish qaytariladi (failed ish hisobga kirmaydi), qayta bosish mumkin",
  { skip },
  async () => {
    await fresh();
    await clearBank();
    genImpl = async () => ({ status: "error", error: "verify_failed: timeout", cost_usd: 0.04 });
    const u = await mkUser(6);
    const job = await mkJob(u);
    const before = await queue.usage(u.id, new Date(), "practice");
    await press(6, job);
    const j = await settled(job.id);
    assert.equal(JSON.parse(j.meta).qzState, "failed");
    assert.equal(polls.length, 0);
    assert.ok(texts.includes(QZ_TEXT.failed));
    const pj = await prisma.aiJob.findFirst({ where: { kind: "practice" } });
    assert.equal(pj.status, "failed");
    assert.ok(Math.abs(pj.costUsd - 0.04) < 1e-9, "xarajat byudjetda qoladi");
    assert.equal(
      (await queue.usage(u.id, new Date(), "practice")).usedToday,
      before.usedToday,
      "urinish qaytarildi",
    );
    genImpl = async (_s, _sol, n) => ({
      status: "ok",
      items: Array.from({ length: n }, (_, i) => goodAi(i)),
      cost_usd: 0.05,
    });
    assert.equal((await press(6, job)).toast, QZ_TEXT.started);
    assert.equal(JSON.parse((await settled(job.id)).meta).qzState, "done");
  },
);

test(
  "kvota tugagan va bank bo'sh: model chaqirilmaydi, tugma qayta bosiladigan holatda",
  { skip },
  async () => {
    await fresh();
    await clearBank();
    const u = await mkUser(7);
    const job = await mkJob(u);
    await burnPractice(u); // today's explain-type limit (5) is already used
    const r = await press(7, job);
    assert.equal(r.toast, QZ_TEXT.quota);
    assert.equal(genCalls.length, 0);
    assert.equal(
      await prisma.aiJob.count({ where: { kind: "practice" } }),
      5,
      "no new practice job beyond the 5 burned ones",
    );
    assert.equal(
      JSON.parse((await prisma.aiJob.findUnique({ where: { id: job.id } })).meta).qzState,
      "failed",
    );
  },
);

test(
  "kvota tugagan, lekin bankda bor: bank savollari baribir beriladi (bepul)",
  { skip },
  async () => {
    await fresh();
    await clearBank();
    await addBank();
    const u = await mkUser(8);
    const job = await mkJob(u);
    await burnPractice(u);
    await press(8, job);
    await settled(job.id);
    assert.equal(genCalls.length, 0);
    assert.equal(polls.length, 1);
  },
);

test(
  "faqat ish egasi bosa oladi; boshqa foydalanuvchi / noma'lum ish rad etiladi",
  { skip },
  async () => {
    await fresh();
    const u = await mkUser(9);
    await mkUser(10);
    const job = await mkJob(u);
    assert.equal((await press(10, job)).toast, QZ_TEXT.gone);
    assert.equal(
      (await svc.quiz.handleCallback({ from: { id: tg + 9 }, data: "qz:nope" })).toast,
      "Noma'lum tugma",
    );
    assert.equal(
      (await press(9, { id: "00000000-0000-0000-0000-000000000000" })).toast,
      QZ_TEXT.gone,
    );
    const failedJob = await mkJob(u, { status: "failed" });
    assert.equal((await press(9, failedJob)).toast, QZ_TEXT.missing);
    assert.equal(polls.length, 0);
    assert.equal(genCalls.length, 0);
  },
);

test("ikki marta tez bosish bir marta ishlaydi (atomik)", { skip }, async () => {
  await fresh();
  await clearBank();
  const u = await mkUser(11);
  const job = await mkJob(u);
  const [a, b] = await Promise.all([press(11, job), press(11, job)]);
  await settled(job.id);
  assert.equal(genCalls.length, 1);
  assert.ok(
    [a.toast, b.toast].includes(QZ_TEXT.running) ||
      [a.toast, b.toast].includes(QZ_TEXT.busy) ||
      [a.toast, b.toast].includes(QZ_TEXT.done),
    JSON.stringify([a, b]),
  );
  assert.equal(polls.length, QZ_COUNT);
});

test(
  "poldagi yaroqsiz bank savollari (juda uzun variant, ochiq javob, LaTeX qoldig'i) import qilinmaydi",
  { skip },
  async () => {
    await fresh();
    await clearBank();
    await addBank({
      options: [
        ["2", true],
        ["x".repeat(101), false],
      ],
    });
    await addBank({ options: [["2", true]] });
    await addBank({ content: String.raw`\( \unknown{3} \) nima?` });
    await addBank({ type: "open", content: "ochiq a/b" });
    const added = await svc.quiz.syncBank("matematika", "kvadrat");
    assert.equal(added, 0);
    assert.equal(await prisma.practiceQuestion.count(), 0);
    await addBank();
    svc.quiz.lastSync = new Map();
    assert.equal(await svc.quiz.syncBank("matematika", "kvadrat"), 1);
    svc.quiz.lastSync = new Map();
    assert.equal(
      await svc.quiz.syncBank("matematika", "kvadrat"),
      0,
      "takroriy import yo'q (idempotent)",
    );
  },
);

test(
  "Batafsil tugmasi mashq holatini buzmaydi: meta kalitlari qo'shiladi, o'chmaydi",
  { skip },
  async () => {
    await fresh();
    await clearBank();
    const u = await mkUser(12);
    const job = await mkJob(u, {}, { bfState: "done" });
    await press(12, job);
    const meta = JSON.parse((await settled(job.id)).meta);
    assert.equal(meta.bfState, "done");
    assert.equal(meta.qzState, "done");
    assert.equal(meta.statement, STATEMENT);
  },
);
