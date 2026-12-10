/** "Kun masalasi" [workstream K]: pure helpers + AiDailyService on a real SQLite copy with a fake worker and fake Telegram (no model, no network). */
import { test, beforeAll, afterAll } from "vitest";
import assert from "node:assert";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "../prisma/client-options.cjs";
import { AiQueueService } from "../dist/ai/ai-queue.service.js";
import { AiSolveService } from "../dist/ai/ai-solve.service.js";
import { AiDailyService } from "../dist/ai/ai-daily.service.js";
import {
  DAILY_TEXT,
  decideDaily,
  dailyKeyboard,
  dailyLink,
  isDailyDate,
  normStem,
  parseChannelId,
  parseDailyStart,
  tashkentDate,
  tashkentMinutes,
} from "../dist/ai/application/daily.js";
import { parseArgs, run as runScript } from "../scripts/daily-post.mjs";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
const DATE = "2026-11-16";
/** Tashkent wall-clock time on DATE as an instant. */
const at = (hh, mm = 0, date = DATE) =>
  new Date(`${date}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:00`);
const row = (over = {}) => ({
  status: "ready",
  attempts: 1,
  updatedAt: 0,
  postedAt: null,
  error: null,
  ...over,
});
const d = (hh, mm, r, extra = {}) =>
  decideDaily({ minutes: hh * 60 + mm, nowMs: 10_000_000_000, row: r, ...extra });

// ───────── pure ─────────
test("tashkentDate / tashkentMinutes: UTC+5, kun chegarasi", () => {
  assert.equal(tashkentDate(new Date("2026-11-14T19:30:00Z")), "2026-11-15");
  assert.equal(tashkentDate(new Date("2026-11-14T18:59:00Z")), "2026-11-14");
  assert.equal(tashkentMinutes(at(8, 5)), 8 * 60 + 5);
  assert.equal(tashkentMinutes(at(23, 59)), 23 * 60 + 59);
});

test("isDailyDate / parseDailyStart / parseChannelId / normStem", () => {
  assert.ok(isDailyDate("2026-11-16"));
  for (const bad of [
    "2026-13-01",
    "2026-02-30",
    "16.11.2026",
    "",
    null,
    undefined,
    20261116,
    "2026-11-16x",
  ])
    assert.equal(isDailyDate(bad), false, String(bad));
  assert.equal(parseDailyStart("daily_2026-11-16"), "2026-11-16");
  for (const bad of ["daily_", "daily_2026-13-40", "daily_2026-11-16;x", "g_2026-11-16", "ref_1"])
    assert.equal(parseDailyStart(bad), null, bad);
  assert.equal(parseChannelId("-1001234567890"), "-1001234567890");
  assert.equal(parseChannelId("@kunmasalasi"), "@kunmasalasi");
  for (const bad of ["", undefined, "abc", "12", "@a", "-100 123", "--1001"])
    assert.equal(parseChannelId(bad), "", String(bad));
  assert.equal(normStem("  Yeching:  X²−5x ! "), normStem("yeching x² 5x"));
});

test("dailyKeyboard: URL tugma ?start=daily_<sana>, callback_data emas; yaroqsiz kirish = tugmasiz", () => {
  const kb = dailyKeyboard("OliyBot", DATE);
  assert.equal(kb.inline_keyboard[0][0].text, "Yechimni botda ko'rish");
  assert.equal(kb.inline_keyboard[0][0].url, "https://t.me/OliyBot?start=daily_2026-11-16");
  assert.equal(kb.inline_keyboard[0][0].callback_data, undefined);
  assert.equal(dailyLink("OliyBot", DATE), kb.inline_keyboard[0][0].url);
  assert.equal(dailyKeyboard("", DATE), undefined);
  assert.equal(dailyKeyboard("OliyBot", "2026-99-99"), undefined);
});

test("decideDaily: kun jadvali (07:40 tayyorlash, 08:00 post, 20:00 yechim) va salbiy holatlar", () => {
  assert.deepEqual(d(7, 39, null), { act: "none", why: "too_early" });
  assert.deepEqual(d(7, 40, null), { act: "generate" });
  assert.deepEqual(d(19, 0, null), { act: "none", why: "too_late" });
  assert.deepEqual(d(3, 0, null, { force: true }), { act: "generate" });
  assert.deepEqual(d(7, 50, row()), { act: "none", why: "wait_post_time" });
  assert.deepEqual(d(8, 0, row()), { act: "post" });
  assert.deepEqual(d(19, 0, row()), { act: "skip" });
  assert.deepEqual(d(19, 30, row(), { force: true }), { act: "post" });
  const posted = row({ status: "posted", postedAt: 10_000_000_000 - 3 * 3_600_000 });
  assert.deepEqual(d(19, 59, posted), { act: "none", why: "wait_reveal_time" });
  assert.deepEqual(d(20, 0, posted), { act: "reveal" });
  assert.deepEqual(d(23, 59, posted), { act: "reveal" });
  assert.equal(
    d(20, 0, row({ status: "posted", postedAt: 10_000_000_000 - 10 * 60_000 })).act,
    "none",
    "yechim muammodan keyin kamida 1 soat o'tgach",
  );
  assert.deepEqual(d(9, 0, posted, { forceReveal: true }), { act: "reveal" });
  for (const st of ["revealed", "skipped", "uncertain"])
    assert.equal(d(20, 30, row({ status: st })).act, "none", st);
  // claims left by a dead process
  assert.deepEqual(d(9, 0, row({ status: "generating", updatedAt: 10_000_000_000 - 3_600_000 })), {
    act: "recover",
    step: "generating",
  });
  assert.equal(
    d(9, 0, row({ status: "generating", updatedAt: 10_000_000_000 - 60_000 })).act,
    "none",
  );
  assert.deepEqual(d(9, 0, row({ status: "posting", updatedAt: 10_000_000_000 - 3_600_000 })), {
    act: "recover",
    step: "posting",
  });
  assert.equal(
    d(9, 0, row({ status: "posting", updatedAt: 10_000_000_000 - 60_000 })).act,
    "none",
    "yangi 'posting' tegilmaydi",
  );
  assert.deepEqual(d(21, 0, row({ status: "revealing", updatedAt: 10_000_000_000 - 3_600_000 })), {
    act: "recover",
    step: "revealing",
  });
  // failed generation: one automatic retry after 30 min, not more, not outside the window
  const f = (over) =>
    row({ status: "failed", attempts: 1, updatedAt: 10_000_000_000 - 31 * 60_000, ...over });
  assert.deepEqual(d(9, 0, f()), { act: "retry" });
  assert.equal(d(9, 0, f({ updatedAt: 10_000_000_000 - 5 * 60_000 })).act, "none");
  assert.equal(d(9, 0, f({ attempts: 2 })).act, "none");
  assert.equal(d(20, 0, f()).act, "none");
  assert.deepEqual(d(9, 0, f({ attempts: 2, updatedAt: 10_000_000_000 - 1000 }), { force: true }), {
    act: "retry",
  });
  // Telegram refused: back-off
  assert.equal(
    d(9, 0, row({ error: "send_failed:x", updatedAt: 10_000_000_000 - 60_000 })).act,
    "none",
  );
  assert.equal(
    d(9, 0, row({ error: "send_failed:x", updatedAt: 10_000_000_000 - 20 * 60_000 })).act,
    "post",
  );
});

// ───────── DB ─────────
let dir, prisma, queue, svc, tg, execCalls, execImpl, alerts, tgImpl;
beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aidaily-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  ensureAiSchema(raw);
  raw.close();
  prisma = new PrismaClient(prismaOptions("file:" + db.replace(/\\/g, "/")));
  queue = new AiQueueService(prisma);
  process.env.AI_STORAGE_DIR = join(dir, "ai");
  svc = new AiDailyService(prisma, queue, new AiSolveService(prisma, queue));
});
afterAll(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const goodRes = (over = {}) => ({
  status: "ok",
  date: DATE,
  subject: "matematika",
  topic: "kvadrat tenglama",
  verified: true,
  cost_usd: 0.21,
  statement: "x^2-5x+6=0 ning ildizlari yig'indisi?",
  post_text:
    "🧮 **Kun masalasi** · Algebra\n\nx^2-5x+6=0 ning ildizlari yig'indisi?\n\nJavobingizni izohlarda yozing.",
  solution: "✅ **Kun masalasi: yechim**\n\n**Shart.** x^2-5x+6=0\n\n## Javob\n\n5",
  final_answer: "5",
  ...over,
});

const fresh = async (cfg = {}) => {
  await prisma.dailyPost.deleteMany({});
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({
    data: { enabled: true, monthlyBudgetUsd: 50, dailyFreeLimit: 3, ...cfg },
  });
  execCalls = [];
  alerts = [];
  tg = [];
  execImpl = async () => goodRes();
  tgImpl = async (method) => ({ ok: true, result: { message_id: 1000 + tg.length } });
  svc.deps = {
    exec: async (args, timeoutMs) => {
      const i = args.indexOf("--previous-file");
      execCalls.push({
        args,
        timeoutMs,
        previous: i >= 0 ? JSON.parse(readFileSync(args[i + 1], "utf8")) : null,
      });
      return execImpl(args);
    },
    tg: async (method, body) => {
      tg.push({ method, body });
      return tgImpl(method, body);
    },
    botUsername: () => "OliyBot",
    channelId: () => "-1001234567890",
  };
  svc.blockedUntil = 0;
  svc.busy = false;
  queue.alertAdmins = async (t) => void alerts.push(t);
};
const rowOf = () => prisma.dailyPost.findUnique({ where: { date: DATE } });
const sent = (m) => tg.filter((c) => c.method === m);

test(
  "o'chiq: DAILY_CHANNEL_ID yo'q => hech narsa qilinmaydi (model ham, Telegram ham, qator ham)",
  { skip },
  async () => {
    await fresh();
    svc.deps.channelId = () => parseChannelId(undefined);
    assert.equal(await svc.runOnce(DATE, { now: at(8, 30) }), "off");
    assert.equal(await svc.tick(at(8, 30)), "off");
    assert.equal(execCalls.length + tg.length, 0);
    assert.equal(await prisma.dailyPost.count(), 0);
    assert.equal(await prisma.aiJob.count({ where: { kind: "daily" } }), 0);
  },
);

test(
  "to'liq kun: 07:45 tayyorlash -> 08:00 post (URL tugma) -> 20:00 yechim (javob sifatida); qayta ishga tushirish ikki marta yubormaydi",
  { skip },
  async () => {
    await fresh({ dailyFreeLimit: 0 }); // tizim ishi foydalanuvchi kvotasini chetlab o'tadi
    assert.equal(await svc.tick(at(7, 39)), "none", "juda erta");
    assert.equal(await svc.tick(at(7, 45)), "generated");
    assert.equal(execCalls.length, 1);
    assert.deepEqual(execCalls[0].args.slice(0, 4), ["-m", "aisolver.daily", "--date", DATE]);
    assert.deepEqual(execCalls[0].previous, []);
    let r = await rowOf();
    assert.equal(r.status, "ready");
    assert.equal(r.costUsd, 0.21);
    const job = await prisma.aiJob.findFirst({ where: { kind: "daily" } });
    assert.equal(job.status, "done");
    assert.equal(job.costUsd, 0.21, "xarajat oylik byudjetga yoziladi");
    assert.equal(tg.length, 0, "tayyorlash kanalga yozmaydi");
    assert.equal(await svc.tick(at(7, 55)), "none", "08:00 gacha post yo'q");
    assert.equal(await svc.tick(at(8, 0)), "posted");
    assert.equal(sent("sendRichMessage").length, 1);
    const post = sent("sendRichMessage")[0].body;
    assert.equal(post.chat_id, "-1001234567890");
    assert.match(post.rich_message.markdown, /Kun masalasi/);
    assert.doesNotMatch(post.rich_message.markdown, /Javob\s*\n/, "post faqat masala");
    assert.equal(
      post.reply_markup.inline_keyboard[0][0].url,
      "https://t.me/OliyBot?start=daily_2026-11-16",
    );
    r = await rowOf();
    assert.equal(r.status, "posted");
    assert.equal(r.channelMessageId, 1001);
    // restart / repeated passes / two instances at once: nothing is sent again
    assert.equal(await svc.tick(at(8, 1)), "none");
    const [a, b] = await Promise.all([
      svc.runOnce(DATE, { now: at(8, 2) }),
      svc.runOnce(DATE, { now: at(8, 2) }),
    ]);
    assert.deepEqual([a, b], ["none", "none"]);
    assert.equal(sent("sendRichMessage").length, 1);
    assert.equal(await svc.tick(at(19, 59)), "none");
    assert.equal(await svc.tick(at(20, 0)), "revealed");
    const rev = sent("sendRichMessage")[1].body;
    assert.equal(rev.reply_parameters.message_id, 1001, "yechim ertalabki postga javob sifatida");
    assert.equal(rev.reply_markup, undefined);
    assert.match(rev.rich_message.markdown, /yechim/);
    assert.equal((await rowOf()).status, "revealed");
    assert.equal(await svc.tick(at(20, 1)), "none");
    assert.equal(await svc.tick(at(23, 0)), "none");
    assert.equal(sent("sendRichMessage").length, 2);
    assert.equal(execCalls.length, 1, "butun kun davomida bitta generatsiya");
  },
);

test("bir vaqtda ikki generatsiya: unique(date) — bittasi model chaqiradi", { skip }, async () => {
  await fresh();
  execImpl = async () => {
    await new Promise((r) => setTimeout(r, 50));
    return goodRes();
  };
  const rs = await Promise.all([
    svc.runOnce(DATE, { now: at(8, 0) }),
    svc.runOnce(DATE, { now: at(8, 0) }),
  ]);
  assert.deepEqual(rs.slice().sort(), ["exists", "generated"]);
  assert.equal(execCalls.length, 1);
  assert.equal(await prisma.dailyPost.count({ where: { date: DATE } }), 1);
  assert.equal(await prisma.aiJob.count({ where: { kind: "daily" } }), 1);
});

test(
  "dublikat sana: tayyor qator bor => yangi generatsiya yo'q; oldingi masalalar workerga beriladi",
  { skip },
  async () => {
    await fresh();
    await prisma.dailyPost.create({
      data: {
        date: "2026-11-15",
        status: "revealed",
        statement: "Oldingi masala: x+1=2 ni yeching.",
      },
    });
    await prisma.dailyPost.create({
      data: { date: "2026-11-17", status: "posted", statement: "Kelajak sanasi masalasi" },
    }); // boshqa sana tegmaydi
    assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "generated");
    assert.deepEqual(execCalls[0].previous.slice(0, 1), ["Oldingi masala: x+1=2 ni yeching."]);
    const n = execCalls.length;
    assert.equal(await svc.runOnce(DATE, { now: at(9, 0) }), "posted");
    assert.equal(await svc.runOnce(DATE, { now: at(9, 1) }), "none");
    assert.equal(execCalls.length, n);
  },
);

test(
  "tasdiqlanmagan / bo'sh / takror masala: hech qachon postga chiqmaydi, xarajat yoziladi, adminlar ogohlantiriladi",
  { skip },
  async () => {
    const cases = [
      ["empty", { status: "empty", reason: "a:unverified; b:unverified", cost_usd: 0.4 }, 0.4],
      ["error", { status: "error", error: "provider_key_missing:api", cost_usd: 0 }, 0],
      ["verified=false", goodRes({ verified: false, cost_usd: 0.3 }), 0.3],
      ["verified yo'q", goodRes({ verified: undefined, cost_usd: 0.3 }), 0.3],
      ["bo'sh solution", goodRes({ solution: "", cost_usd: 0.3 }), 0.3],
      ["bo'sh post", goodRes({ post_text: " ", cost_usd: 0.3 }), 0.3],
      ["juda uzun post", goodRes({ post_text: "x".repeat(4000), cost_usd: 0.3 }), 0.3],
    ];
    for (const [name, res, cost] of cases) {
      await fresh();
      execImpl = async () => res;
      assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "generate_failed", name);
      const r = await rowOf();
      assert.equal(r.status, "failed", name);
      assert.equal(r.postText, "", name);
      assert.equal(
        (await prisma.aiJob.findFirst({ where: { kind: "daily" } })).status,
        "failed",
        name,
      );
      assert.equal(
        (await prisma.aiJob.findFirst({ where: { kind: "daily" } })).costUsd,
        cost,
        name,
      );
      assert.equal(alerts.length, 1, name);
      assert.match(alerts[0], /tayyorlanmadi/);
      await prisma.dailyPost.update({ where: { date: DATE }, data: { updatedAt: at(8, 0) } }); // clock of the test = Tashkent 08:00
      assert.equal(
        await svc.runOnce(DATE, { now: at(8, 5) }),
        "none",
        name + ": darhol qayta urinish yo'q",
      );
      assert.equal(tg.length, 0, name);
    }
    // API-side duplicate guard (the worker already checked): an identical earlier statement is refused
    await fresh();
    await prisma.dailyPost.create({
      data: {
        date: "2026-11-15",
        status: "revealed",
        statement: "X^2-5x+6=0 ning ildizlari yig'indisi?",
      },
    });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "generate_failed");
    assert.equal((await rowOf()).error, "duplicate");
    assert.equal(tg.length, 0);
  },
);

test(
  "generatsiya xatosi: 30 daqiqadan keyin BITTA avtomatik qayta urinish, undan ortiq emas",
  { skip },
  async () => {
    await fresh();
    execImpl = async () => ({ status: "empty", reason: "x", cost_usd: 0.1 });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "generate_failed");
    const age = async (mins, now) =>
      prisma.dailyPost.update({
        where: { date: DATE },
        data: { updatedAt: new Date(now.getTime() - mins * 60_000) },
      });
    await age(5, at(8, 10));
    assert.equal(await svc.runOnce(DATE, { now: at(8, 10) }), "none", "backoff");
    await age(31, at(8, 40));
    execImpl = async () => goodRes();
    assert.equal(await svc.runOnce(DATE, { now: at(8, 40) }), "generated");
    const r = await rowOf();
    assert.equal(r.attempts, 2);
    assert.equal(r.status, "ready");
    assert.equal(r.costUsd, 0.1 + 0.21, "ikkala urinish xarajati");
    // second failure: no third attempt
    await fresh();
    execImpl = async () => ({ status: "empty", reason: "x", cost_usd: 0.1 });
    await svc.runOnce(DATE, { now: at(8, 0) });
    await age(31, at(8, 40));
    assert.equal(await svc.runOnce(DATE, { now: at(8, 40) }), "generate_failed");
    await age(120, at(11, 0));
    assert.equal(await svc.runOnce(DATE, { now: at(11, 0) }), "none");
    assert.equal(execCalls.length, 2);
  },
);

test(
  "byudjet tugagan / xizmat o'chiq: model chaqirilmaydi, qator qolmaydi; keyin ochilsa davom etadi",
  { skip },
  async () => {
    await fresh({ monthlyBudgetUsd: 0.1, estCostUsd: 0.25 });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "blocked_budget");
    assert.equal(execCalls.length, 0);
    assert.equal(await prisma.dailyPost.count(), 0, "xarajat bo'lmadi => qator ham yo'q");
    assert.equal(await prisma.aiJob.count({ where: { kind: "daily" } }), 0);
    assert.equal(
      await svc.runOnce(DATE, { now: at(8, 1) }),
      "none",
      "qisqa vaqt qayta so'ralmaydi",
    );
    await prisma.aiConfig.update({ where: { id: "singleton" }, data: { monthlyBudgetUsd: 50 } });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 12) }), "generated");
    assert.equal(execCalls.length, 1);

    await fresh({ enabled: false });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "blocked_disabled");
    assert.equal(execCalls.length, 0);
    assert.equal(await prisma.dailyPost.count(), 0);
    // an already generated post is still delivered while the service is off (the money is spent)
    await fresh({ enabled: false });
    await prisma.dailyPost.create({
      data: { date: DATE, status: "ready", statement: "s", postText: "p", solution: "sol" },
    });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 30) }), "posted");
  },
);

test(
  "byudjet: oldingi sarf + kutilayotgan zaxira chegaradan oshsa daily ish rad etiladi (oylik hisobga kiradi)",
  { skip },
  async () => {
    await fresh({ monthlyBudgetUsd: 1, estCostUsd: 0.25 });
    const u = await prisma.user.findFirst();
    await prisma.aiJob.create({
      data: {
        userId: u.id,
        kind: "image_solve",
        status: "done",
        costUsd: 0.9,
        createdAt: at(1, 0),
        finishedAt: at(1, 1),
      },
    });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "blocked_budget");
    assert.equal(execCalls.length, 0);
  },
);

test(
  "Telegram uzilishi (noma'lum natija): 'uncertain', qayta yuborilmaydi, adminga xabar; --force bilan qayta yuboriladi",
  { skip },
  async () => {
    await fresh();
    await svc.runOnce(DATE, { now: at(7, 45) });
    tgImpl = async () => {
      throw new Error("fetch failed");
    };
    assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "uncertain");
    assert.equal((await rowOf()).status, "uncertain");
    assert.match(alerts.at(-1), /noma'lum/);
    const n = tg.length;
    tgImpl = async () => ({ ok: true, result: { message_id: 55 } });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 30) }), "none");
    assert.equal(await svc.runOnce(DATE, { now: at(9, 30) }), "none");
    assert.equal(tg.length, n, "o'zi qayta yubormaydi");
    assert.equal(await svc.runOnce(DATE, { now: at(10, 0), force: true }), "posted");
    assert.equal((await rowOf()).channelMessageId, 55);
  },
);

test(
  "jarayon yuborish paytida o'ldi ('posting' qolib ketdi): yangi bo'lsa tegilmaydi, eski bo'lsa 'uncertain' — hech qachon avtomatik qayta yuborilmaydi",
  { skip },
  async () => {
    await fresh();
    await prisma.dailyPost.create({
      data: { date: DATE, status: "posting", statement: "s", postText: "p", solution: "sol" },
    });
    await prisma.dailyPost.update({
      where: { date: DATE },
      data: { updatedAt: new Date(at(8, 5).getTime() - 60_000) },
    });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 5) }), "none");
    assert.equal(tg.length, 0);
    assert.equal(await svc.runOnce(DATE, { now: at(8, 30) }), "recovered");
    assert.equal((await rowOf()).status, "uncertain");
    assert.equal(await svc.runOnce(DATE, { now: at(8, 45) }), "none");
    assert.equal(tg.length, 0);
    assert.match(alerts[0], /noma'lum/);
    // same for the reveal
    await fresh();
    await prisma.dailyPost.create({
      data: {
        date: DATE,
        status: "revealing",
        statement: "s",
        postText: "p",
        solution: "sol",
        channelMessageId: 7,
        postedAt: at(8, 0),
      },
    });
    await prisma.dailyPost.update({
      where: { date: DATE },
      data: { updatedAt: new Date(at(20, 0).getTime() - 3_600_000) },
    });
    assert.equal(await svc.runOnce(DATE, { now: at(20, 30) }), "recovered");
    assert.equal(tg.length, 0);
    // a generation that died
    await fresh();
    await prisma.dailyPost.create({ data: { date: DATE, status: "generating", attempts: 1 } });
    await prisma.dailyPost.update({
      where: { date: DATE },
      data: { updatedAt: new Date(at(8, 0).getTime() - 3_600_000) },
    });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "recovered");
    assert.equal((await rowOf()).status, "failed");
    assert.equal(execCalls.length, 0);
  },
);

test(
  "Telegram rad etdi (ok:false): qator 'ready'da qoladi, 15 daqiqa kutiladi, ogohlantirish bir marta; keyin yuboriladi",
  { skip },
  async () => {
    await fresh();
    await svc.runOnce(DATE, { now: at(7, 45) });
    tgImpl = async () => ({ ok: false, description: "Bad Request: chat not found" });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "send_failed");
    assert.equal(sent("sendRichMessage").length, 1);
    assert.equal(sent("sendMessage").length, 1, "oddiy matn zaxirasi urinildi");
    assert.equal(sent("sendMessage")[0].body.parse_mode, "HTML");
    assert.equal(
      sent("sendMessage")[0].body.reply_markup.inline_keyboard[0][0].url.includes(
        "daily_2026-11-16",
      ),
      true,
    );
    let r = await rowOf();
    assert.equal(r.status, "ready");
    assert.match(r.error, /chat not found/);
    assert.equal(alerts.length, 1);
    await prisma.dailyPost.update({
      where: { date: DATE },
      data: { updatedAt: new Date(at(8, 5).getTime() - 5 * 60_000) },
    });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 5) }), "none");
    await prisma.dailyPost.update({
      where: { date: DATE },
      data: { updatedAt: new Date(at(8, 20).getTime() - 20 * 60_000) },
    });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 20) }), "send_failed");
    assert.equal(alerts.length, 1, "ogohlantirish seriyada bir marta");
    tgImpl = async () => ({ ok: true, result: { message_id: 9 } });
    await prisma.dailyPost.update({
      where: { date: DATE },
      data: { updatedAt: new Date(at(8, 40).getTime() - 20 * 60_000) },
    });
    assert.equal(await svc.runOnce(DATE, { now: at(8, 40) }), "posted");
    r = await rowOf();
    assert.equal(r.error, null);
    assert.equal(r.channelMessageId, 9);
  },
);

test("rich rad etilsa oddiy xabarga tushadi va BITTA post bo'ladi", { skip }, async () => {
  await fresh();
  await svc.runOnce(DATE, { now: at(7, 45) });
  tgImpl = async (m) =>
    m === "sendRichMessage"
      ? { ok: false, description: "rich unsupported" }
      : { ok: true, result: { message_id: 77 } };
  assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "posted");
  assert.equal((await rowOf()).channelMessageId, 77);
  assert.equal(await svc.runOnce(DATE, { now: at(8, 1) }), "none");
  assert.equal(sent("sendMessage").length, 1);
});

test(
  "19:00 gacha chiqmagan masala 'skipped' (yechim ham yo'q); --force bilan chiqariladi",
  { skip },
  async () => {
    await fresh();
    await prisma.dailyPost.create({
      data: { date: DATE, status: "ready", statement: "s", postText: "p", solution: "sol" },
    });
    assert.equal(await svc.runOnce(DATE, { now: at(19, 30) }), "skipped");
    assert.equal((await rowOf()).status, "skipped");
    assert.match(alerts[0], /o'tkazib yuborildi/);
    assert.equal(await svc.runOnce(DATE, { now: at(20, 30) }), "none");
    assert.equal(tg.length, 0);
    assert.equal(await svc.runOnce(DATE, { now: at(19, 40), force: true }), "posted");
  },
);

test(
  "--force: posted/revealed qator qayta yuborilmaydi; yangi sana uchun vaqt oynasini chetlab o'tadi; --reveal faqat posted'da",
  { skip },
  async () => {
    await fresh();
    assert.equal(await svc.runOnce(DATE, { now: at(3, 0) }), "none", "vaqtsiz so'rov — erta");
    assert.equal(await svc.runOnce(DATE, { now: at(3, 0), force: true }), "generated");
    assert.equal(await svc.runOnce(DATE, { now: at(3, 1), force: true }), "posted");
    const n = tg.length;
    assert.equal(
      await svc.runOnce(DATE, { now: at(3, 2), force: true }),
      "none",
      "posted qator --force bilan qayta e'lon qilinmaydi",
    );
    assert.equal(await svc.runOnce(DATE, { now: at(3, 3), forceReveal: true }), "revealed");
    assert.equal(
      await svc.runOnce(DATE, { now: at(3, 4), force: true, forceReveal: true }),
      "none",
    );
    assert.equal(tg.length, n + 1);
    assert.equal(execCalls.length, 1);
  },
);

test(
  "dryRun: matnni qaytaradi, Telegram va daily_posts'ga tegmaydi, xarajat byudjetga yoziladi; byudjet tugasa rad",
  { skip },
  async () => {
    await fresh();
    const r = await svc.dryRun(DATE, at(10, 0));
    assert.equal(r.ok, true);
    assert.match(r.result.post_text, /Kun masalasi/);
    assert.equal(tg.length, 0);
    assert.equal(await prisma.dailyPost.count(), 0);
    const job = await prisma.aiJob.findFirst({ where: { kind: "daily" } });
    assert.equal(job.status, "done");
    assert.equal(job.costUsd, 0.21);
    assert.match(job.meta, /dryRun/);
    await fresh({ monthlyBudgetUsd: 0.1 });
    assert.deepEqual(await svc.dryRun(DATE, at(10, 0)), { ok: false, reason: "budget" });
    assert.equal(execCalls.length, 0);
  },
);

test(
  "yaroqsiz sana rad etiladi; tizim foydalanuvchisi bloklangan va xabar olmaydi",
  { skip },
  async () => {
    await fresh();
    await assert.rejects(() => svc.runOnce("16-11-2026", { now: at(8, 0) }), /bad_date/);
    await assert.rejects(() => svc.dryRun("2026-02-30"), /bad_date/);
    await svc.runOnce(DATE, { now: at(8, 0) });
    const u = await prisma.user.findUnique({ where: { telegramId: "system:daily" } });
    assert.equal(u.isBlocked, true);
    assert.equal(u.notifyOptOut, true);
  },
);

test("daily-post.mjs: argumentlar va salbiy holatlar", () => {
  assert.deepEqual(parseArgs([]), { dryRun: false, force: false, reveal: false, date: null });
  assert.deepEqual(parseArgs(["--dry-run", "--date", "2026-11-16"]), {
    dryRun: true,
    force: false,
    reveal: false,
    date: "2026-11-16",
  });
  assert.equal(parseArgs(["--force"]).force, true);
  for (const bad of [
    ["--date"],
    ["--date", "16-11-2026"],
    ["--date", "2026-02-30"],
    ["--wat"],
    ["--dry-run", "--force"],
    ["--dry-run", "--reveal"],
  ]) {
    assert.throws(() => parseArgs(bad), Error, bad.join(" "));
  }
});

test(
  "daily-post.mjs --dry-run: faqat matn chiqadi (Telegram/qator yo'q); oddiy ishga tushirish holatni qaytaradi",
  { skip },
  async () => {
    await fresh();
    const out = await runScript(["--dry-run", "--date", DATE], svc, tashkentDate);
    assert.match(out, /08:00 POST/);
    assert.match(out, /20:00 YECHIM/);
    assert.match(out, /kanalga yuborilmadi/);
    assert.equal(tg.length, 0);
    assert.equal(await prisma.dailyPost.count(), 0);
    await fresh({ enabled: false });
    assert.match(await runScript(["--dry-run", "--date", DATE], svc, tashkentDate), /o'chiq/);
    await fresh();
    assert.match(
      await runScript(["--force", "--date", DATE], svc, tashkentDate),
      new RegExp(`${DATE}: generated`),
    );
    assert.match(await runScript(["--force", "--date", DATE], svc, tashkentDate), /posted/);
    assert.match(
      await runScript(["--force", "--date", DATE], svc, tashkentDate),
      /none/,
      "ikkinchi --force qayta e'lon qilmaydi",
    );
    assert.equal(sent("sendRichMessage").length, 1);
    assert.match(await runScript(["--reveal", "--date", DATE], svc, tashkentDate), /revealed/);
  },
);

test(
  "worker istisno tashlasa: qator 'failed', ish 'failed', model xarajati 0, hech narsa postga chiqmaydi",
  { skip },
  async () => {
    await fresh();
    execImpl = async () => {
      throw new Error("spawn python3 ENOENT");
    };
    assert.equal(await svc.runOnce(DATE, { now: at(8, 0) }), "generate_failed");
    assert.match((await rowOf()).error, /ENOENT/);
    assert.equal((await prisma.aiJob.findFirst({ where: { kind: "daily" } })).status, "failed");
    assert.equal(tg.length, 0);
    assert.ok(DAILY_TEXT.alertFailed(DATE, "x").includes("--force"));
  },
);
