/** [workstream F] Guest mode: real SQLite, fake Telegram API (no network), fake pipeline. */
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
import { AiGuard } from "../dist/ai/domain/guard.js";
import { AiGuest, GUEST_TEXT, guestPlain, guestWaitFromEnv } from "../dist/ai/ai-guest.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
let dir, prisma, queue, guard, guest, tgCalls, answerOk;

beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aiguest-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  ensureAiSchema(raw);
  raw.close();
  prisma = new PrismaClient(prismaOptions("file:" + db.replace(/\\/g, "/")));
  queue = new AiQueueService(prisma);
  process.env.AI_STORAGE_DIR = join(dir, "ai");
});
afterAll(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const caller = (id, extra = {}) => ({ id, first_name: "Ali", username: "ali" + id, ...extra });
const greq = (id, text = "x^2=4 ni yeching", over = {}) => ({
  queryId: "Q" + id + "-" + Math.random().toString(36).slice(2, 6),
  caller: caller(id),
  text,
  hasPhoto: false,
  chatId: -100,
  ...over,
});

async function fresh({ waitMs = 3000, pollMs = 15, username = "tbot", cfg = {} } = {}) {
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true, ...cfg } });
  guard = new AiGuard();
  tgCalls = [];
  answerOk = true;
  guest = new AiGuest({
    prisma,
    queue,
    guard,
    classifier: () => null,
    tg: async (method, body) => {
      tgCalls.push({ method, body });
      return method === "answerGuestQuery" && !answerOk
        ? { ok: false, description: "QUERY_EXPIRED" }
        : { ok: true };
    },
    botUsername: () => username,
    waitMs,
    pollMs,
  });
}
const answers = () => tgCalls.filter((c) => c.method === "answerGuestQuery");
const art = (c) => c.body.result;
const text = (c) => art(c).input_message_content.message_text;
const button = (c) => art(c).reply_markup?.inline_keyboard?.[0]?.[0];
const lastJob = () => prisma.aiJob.findFirst({ orderBy: { createdAt: "desc" } });
const waitJob = async () => {
  for (let i = 0; i < 100; i++) {
    const j = await lastJob();
    if (j) return j;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("job yaratilmadi");
};

test(
  "tez natija: qisqa yechim guest javobida + 'Batafsil / Daftar -> botda' tugmasi (deep link job id bilan)",
  { skip },
  async () => {
    await fresh();
    await guest.handle(greq(930001));
    const job = await waitJob();
    assert.equal(job.status, "queued");
    assert.equal(
      job.userId,
      (await prisma.user.findUnique({ where: { telegramId: "930001" } })).id,
      "kvota CHAQIRUVCHIGA yoziladi",
    );
    const meta = JSON.parse(job.meta);
    assert.equal(meta.guest, true);
    assert.equal(meta.chatId, 930001, "kech natija chaqiruvchining shaxsiy chatiga");
    assert.equal(
      guest.notifyDone(job.id, "**Javob:** $x=\\pm2$ <b>"),
      true,
      "kutayotgan guest so'rov bor: worker shaxsiy yuborishni o'tkazib yuboradi",
    );
    await guest.idle();
    assert.equal(answers().length, 1);
    assert.equal(art(answers()[0]).type, "article");
    assert.equal(
      text(answers()[0]),
      "<b>Javob:</b> x=±2\n\n🤖 @tbot",
      "xom <b> tegi olib tashlanadi; ulashilgan nusxada watermark [workstream F2]",
    );
    assert.equal(button(answers()[0]).url, `https://t.me/tbot?start=g_${job.id}`);
    assert.equal(button(answers()[0]).text, GUEST_TEXT.moreBtn.uz_latn);
    assert.equal(guest.notifyDone(job.id, "again"), false, "ikkinchi marta javob berilmaydi");
  },
);

test(
  "sekin natija: 'tayyorlanyapti' + deep link; keyin notifyDone=false (shaxsiy yetkazish)",
  { skip },
  async () => {
    await fresh({ waitMs: 60 });
    await guest.handle(greq(930002));
    await guest.idle();
    const job = await waitJob();
    assert.equal(answers().length, 1);
    assert.equal(text(answers()[0]), GUEST_TEXT.placeholder.uz_latn);
    assert.equal(button(answers()[0]).url, `https://t.me/tbot?start=g_${job.id}`);
    assert.equal(guest.notifyDone(job.id, "late"), false);
    assert.equal(answers().length, 1);
  },
);

test("ish yiqildi: 'chiqmadi' javobi; yiqilgan ish kvotani sarflamaydi", { skip }, async () => {
  await fresh();
  await guest.handle(greq(930003));
  const job = await waitJob();
  await prisma.aiJob.update({
    where: { id: job.id },
    data: { status: "failed", error: "pipeline_error" },
  });
  await guest.idle();
  assert.equal(text(answers()[0]), GUEST_TEXT.failed.uz_latn);
  assert.equal(
    (await queue.usage((await prisma.user.findUnique({ where: { telegramId: "930003" } })).id))
      .remainingFree,
    3,
  );
});

test(
  "kvota: 3 bepul/kun CHAQIRUVCHIdan; 4-chi so'rov limit xabari, ish yaratilmaydi",
  { skip },
  async () => {
    await fresh({ waitMs: 20 });
    for (let i = 0; i < 3; i++) {
      await guest.handle(greq(930004));
      await guest.idle();
      await prisma.aiJob.updateMany({ where: { status: "queued" }, data: { status: "done" } }); // 1 faol ish qoidasi
    }
    assert.equal(await prisma.aiJob.count(), 3);
    await guest.handle(greq(930004));
    await guest.idle();
    assert.equal(await prisma.aiJob.count(), 3);
    assert.equal(text(answers()[3]), GUEST_TEXT.daily.uz_latn);
    // boshqa chaqiruvchining kvotasi alohida
    await guest.handle(greq(930005));
    await guest.idle();
    assert.equal(await prisma.aiJob.count(), 4);
  },
);

test(
  "'1 faol ish' qoidasi (guard): ikkinchi chaqiruv navbatda ish yaratmaydi, 'kut' javobi",
  { skip },
  async () => {
    await fresh({ waitMs: 20 });
    await guest.handle(greq(930006));
    await guest.idle();
    await guest.handle(greq(930006));
    await guest.idle();
    assert.equal(await prisma.aiJob.count(), 1);
    assert.equal(answers().length, 2);
    assert.notEqual(text(answers()[1]), GUEST_TEXT.placeholder.uz_latn);
    assert.match(text(answers()[1]), /oldingi|avval|kut/i);
  },
);

test("guard tezlik chegarasi: 6 xabar/daqiqadan keyin model/ish yo'q", { skip }, async () => {
  await fresh({ waitMs: 10 });
  const id = 930007;
  for (let i = 0; i < 6; i++) {
    await guest.handle(greq(id, "salom"));
    await guest.idle();
  }
  const before = tgCalls.length;
  const jobs = await prisma.aiJob.count({ where: { kind: "image_solve" } });
  await guest.handle(greq(id));
  await guest.idle();
  assert.equal(
    await prisma.aiJob.count({ where: { kind: "image_solve" } }),
    jobs,
    "chegaradan keyin masala navbatga tushmaydi",
  );
  assert.ok(tgCalls.length - before <= 1);
});

test("masala emas ('Salom'): do'stona javob, ish/kvota yo'q", { skip }, async () => {
  await fresh();
  await guest.handle(greq(930008, "Salom!"));
  await guest.idle();
  assert.equal(await prisma.aiJob.count({ where: { kind: "image_solve" } }), 0);
  assert.equal(answers().length, 1);
  assert.match(text(answers()[0]), /Salom/);
});

test(
  "NEGATIV: matn yo'q, rasm, bloklangan foydalanuvchi, o'chiq xizmat => ish yaratilmaydi",
  { skip },
  async () => {
    await fresh();
    await guest.handle(greq(930009, "   "));
    await guest.handle(greq(930009, "", { hasPhoto: true }));
    await guest.idle();
    assert.equal(text(answers()[0]), GUEST_TEXT.noTask.uz_latn);
    assert.equal(text(answers()[1]), GUEST_TEXT.photo.uz_latn);
    await prisma.user.updateMany({ where: { telegramId: "930009" }, data: { isBlocked: true } });
    await guest.handle(greq(930009));
    await guest.idle();
    assert.equal(text(answers()[2]), GUEST_TEXT.unavailable.uz_latn);
    await fresh({ cfg: { enabled: false } });
    await guest.handle(greq(930010));
    await guest.idle();
    assert.equal(await prisma.aiJob.count(), 0);
    assert.equal(text(answers()[0]), GUEST_TEXT.unavailable.uz_latn);
  },
);

test("til: replyLang=ru bo'lsa ruscha javob va tugma", { skip }, async () => {
  await fresh({ waitMs: 20 });
  await prisma.user.upsert({
    where: { telegramId: "930011" },
    create: {
      telegramId: "930011",
      language: "uz",
      replyLang: "ru",
      fullName: "A",
      username: "a930011",
    },
    update: { replyLang: "ru" },
  });
  await guest.handle(greq(930011));
  await guest.idle();
  assert.equal(text(answers()[0]), GUEST_TEXT.placeholder.ru);
  assert.equal(button(answers()[0]).text, GUEST_TEXT.openBtn.ru);
});

test("bot username noma'lum: tugma qo'yilmaydi, matn ketadi", { skip }, async () => {
  await fresh({ waitMs: 20, username: "" });
  await guest.handle(greq(930012));
  await guest.idle();
  assert.equal(answers().length, 1);
  assert.equal(art(answers()[0]).reply_markup, undefined);
});

test(
  "answerGuestQuery rad etilsa (query eskirgan): yechim yo'qolmaydi — shaxsiy chatga rich + Batafsil",
  { skip },
  async () => {
    await fresh();
    await guest.handle(greq(930013));
    const job = await waitJob();
    answerOk = false;
    guest.notifyDone(job.id, "**Javob:** $x=2$");
    await guest.idle();
    const priv = tgCalls.find((c) => c.method === "sendRichMessage");
    assert.ok(priv);
    assert.equal(priv.body.chat_id, 930013);
    assert.equal(priv.body.rich_message.markdown, "**Javob:** $x=2$");
    assert.equal(priv.body.reply_markup.inline_keyboard[0][0].callback_data, `bf:${job.id}`);
  },
);

// ───────── /start g_<job> ─────────
async function mkJob(tg, status, meta, createdAt) {
  const u = await prisma.user.upsert({
    where: { telegramId: String(tg) },
    create: { telegramId: String(tg), language: "uz", fullName: "A", username: "u" + tg },
    update: {},
  });
  return prisma.aiJob.create({
    data: {
      userId: u.id,
      kind: "image_solve",
      status,
      meta: JSON.stringify(meta),
      ...(createdAt ? { createdAt } : {}),
    },
  });
}

test(
  "openResult: tayyor yechim shaxsiy chatga rich + Batafsil tugmasi bilan",
  { skip },
  async () => {
    await fresh();
    const j = await mkJob(930020, "done", {
      guest: true,
      solution: "**Javob:** $x=2$",
      statement: "x^2=4",
    });
    assert.equal(await guest.openResult({ id: 930020 }, 930020, j.id), true);
    const c = tgCalls[0];
    assert.equal(c.method, "sendRichMessage");
    assert.equal(c.body.rich_message.markdown, "**Javob:** $x=2$");
    assert.equal(c.body.reply_markup.inline_keyboard[0][0].callback_data, `bf:${j.id}`);
  },
);

test(
  "openResult: rich rad etilsa oddiy matn; ishlayotgan => 'tayyorlanmoqda'; yiqilgan => 'chiqmadi'",
  { skip },
  async () => {
    await fresh();
    const ok = await mkJob(930021, "done", { guest: true, solution: "**A** $x$", statement: "s" });
    const orig = guest.d.tg;
    guest.d.tg = async (m, b) => (m === "sendRichMessage" ? { ok: false } : orig(m, b));
    assert.equal(await guest.openResult({ id: 930021 }, 930021, ok.id), true);
    assert.equal(tgCalls[0].method, "sendMessage");
    assert.match(tgCalls[0].body.text, /<b>A<\/b> x/);
    guest.d.tg = orig;
    tgCalls.length = 0;
    const run = await mkJob(930022, "running", { guest: true });
    assert.equal(await guest.openResult({ id: 930022 }, 930022, run.id), true);
    assert.equal(tgCalls[0].body.text, GUEST_TEXT.waiting.uz_latn);
    const bad = await mkJob(930023, "failed", { guest: true });
    tgCalls.length = 0;
    assert.equal(await guest.openResult({ id: 930023 }, 930023, bad.id), true);
    assert.equal(tgCalls[0].body.text, GUEST_TEXT.failed.uz_latn);
  },
);

test(
  "openResult NEGATIV: begona foydalanuvchi, guest emas, noma'lum id => false va hech narsa yuborilmaydi; eskirgan => 'topilmadi'",
  { skip },
  async () => {
    await fresh();
    const j = await mkJob(930024, "done", { guest: true, solution: "SECRET", statement: "s" });
    assert.equal(
      await guest.openResult({ id: 930099 }, 930099, j.id),
      false,
      "boshqa odamning yechimi sizib chiqmasin",
    );
    const plain = await mkJob(930025, "done", { solution: "S", statement: "s" });
    assert.equal(await guest.openResult({ id: 930025 }, 930025, plain.id), false);
    assert.equal(
      await guest.openResult({ id: 930024 }, 930024, "00000000-0000-4000-8000-000000000000"),
      false,
    );
    assert.equal(tgCalls.length, 0);
    const old = await mkJob(
      930026,
      "done",
      { guest: true, solution: "S", statement: "s" },
      new Date(Date.now() - 25 * 3_600_000),
    );
    assert.equal(await guest.openResult({ id: 930026 }, 930026, old.id), true);
    assert.equal(tgCalls[0].body.text, GUEST_TEXT.notFound.uz_latn);
    assert.ok(!JSON.stringify(tgCalls).includes("SECRET"));
  },
);

// ───────── pure helpers ─────────
test("guestPlain: formula belgilari tozalanadi, HTML-escape, **qalin**, uzun matn qator chegarasida kesiladi", () => {
  const out = guestPlain("**Shart.** $x^2-5x+6=0$\n$$x_1=\\frac{5+1}{2}=3$$\n> eslatma <script>&");
  assert.ok(!out.includes("$") && !out.includes("\\frac"));
  assert.match(out, /<b>Shart\.<\/b> x\^2-5x\+6=0/);
  assert.match(out, /\(5\+1\)\/\(2\)=3/);
  assert.ok(
    out.includes("&lt;") === false || out.includes("&amp;"),
    "tag olib tashlanadi, & ekranlanadi",
  );
  assert.ok(!out.includes("<script>"));
  const long = guestPlain(
    Array.from({ length: 80 }, (_, i) => `qator ${i} `.padEnd(30, "x")).join("\n"),
    900,
  );
  assert.ok(long.length <= 910 && long.endsWith("…"));
  assert.equal(guestPlain("<<<"), "&lt;&lt;&lt;");
  assert.equal(guestPlain(""), "");
  assert.equal(guestPlain("**ochiq"), "ochiq");
});

test("guestWaitFromEnv: standart 12 s; noto'g'ri qiymat e'tiborsiz; 1..60 oralig'i", () => {
  assert.equal(guestWaitFromEnv({}), 12_000);
  assert.equal(guestWaitFromEnv({ AI_GUEST_WAIT_SEC: "20" }), 20_000);
  for (const bad of ["0", "-5", "abc", "61", "NaN", ""])
    assert.equal(guestWaitFromEnv({ AI_GUEST_WAIT_SEC: bad }), 12_000, bad);
});

// ───────── worker integration (AiSolveService.process) ─────────
test(
  "worker: guest ish va kutayotgan so'rov bor => shaxsiy yuborish O'TKAZILADI; yo'q => yuboriladi",
  { skip },
  async () => {
    await fresh();
    const svc = new AiSolveService(prisma, queue);
    const sent = [];
    svc.sendRich = async (chat, md) => sent.push({ chat, md });
    svc.sendText = async () => {};
    svc.sendDraft = async () => {};
    svc.runPipeline = async () => ({
      status: "solved",
      message: "**Javob:** $x=2$",
      verified: true,
      final_answer: "2",
      style: "short",
    });
    svc.guestHook = (id, t) => guest.notifyDone(id, t);

    // 1) a guest query is waiting
    await guest.handle(greq(930030));
    const job = await waitJob();
    await prisma.aiJob.update({ where: { id: job.id }, data: { status: "running" } });
    await svc.process({ id: job.id, meta: JSON.parse(job.meta) });
    await guest.idle();
    assert.equal(sent.length, 0, "guruhda javob berildi, shaxsiy chatga takror yuborilmaydi");
    assert.equal(answers().length, 1);
    assert.match(text(answers()[0]), /Javob/);
    const done = await prisma.aiJob.findUnique({ where: { id: job.id } });
    assert.equal(done.status, "done");
    assert.ok(JSON.parse(done.meta).solution, "Batafsil uchun yechim saqlangan");

    // 2) the guest query already timed out => private delivery with the Batafsil keyboard
    await fresh({ waitMs: 20 });
    svc.guestHook = (id, t) => guest.notifyDone(id, t);
    await guest.handle(greq(930031));
    await guest.idle();
    const j2 = await waitJob();
    await prisma.aiJob.update({ where: { id: j2.id }, data: { status: "running" } });
    await svc.process({ id: j2.id, meta: JSON.parse(j2.meta) });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].chat, 930031);

    // 3) a normal (non-guest) job is never touched by the hook
    let hookCalls = 0;
    svc.guestHook = () => {
      hookCalls++;
      return true;
    };
    const normal = await mkJob(930032, "running", {
      kind: "text",
      chatId: 930032,
      messageId: 5,
      caption: "x^2=4",
    });
    await svc.process({ id: normal.id, meta: JSON.parse(normal.meta) });
    assert.equal(hookCalls, 0);
    assert.equal(sent.length, 2);
  },
);
