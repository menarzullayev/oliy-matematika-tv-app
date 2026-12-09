/** Preflight (guard + language + router) through AiSolveService.handleRequest — real SQLite, fake Telegram/model. */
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
import { AiSolveService } from "../dist/ai/ai-solve.service.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const skip = !existsSync(SEED_DB) && "seed DB yo'q";
let dir, prisma, svc;

beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "ainontask-"));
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

const req = (id, caption, over = {}) => ({
  from: { id, first_name: "Ali" },
  chatId: id,
  messageId: 1,
  kind: "text",
  caption,
  ...over,
});
const fresh = async (cfg = {}) => {
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true, ...cfg } });
  svc.guard.reset();
  svc.classifier = null;
  svc.downloadFile = async () => {};
};
const user = (id) => prisma.user.findUnique({ where: { telegramId: String(id) } });
const jobs = () => prisma.aiJob.findMany({ orderBy: { createdAt: "asc" } });

test(
  "salomlashish: javob beriladi, kvota SARFLANMAYDI, model ishlamaydi, til saqlanadi",
  { skip },
  async () => {
    await fresh();
    const r = await svc.handleRequest(req(930001, "Salom"));
    assert.match(r, /Salom! .* rasm yoki matn/);
    assert.equal((await user(930001)).replyLang, "uz_latn");
    const js = await jobs();
    assert.equal(js.length, 1);
    assert.deepEqual(
      [js[0].kind, js[0].status, js[0].error],
      ["router", "failed", "non_task:chat"],
    );
    const q = new AiQueueService(prisma);
    assert.equal(
      (await q.usage((await user(930001)).id)).remainingFree,
      3,
      "bepul urinish tegilmadi",
    );
  },
);

test(
  "til birinchi xabardan aniqlanadi va keyingi xabarlar uchun SAQLANADI (kirill, ruscha)",
  { skip },
  async () => {
    await fresh();
    assert.match(await svc.handleRequest(req(930002, "Салом")), /Салом! .* расм ёки матн/);
    assert.equal((await user(930002)).replyLang, "uz_cyrl");
    svc.guard.reset();
    assert.match(
      await svc.handleRequest(req(930002, "rahmat")),
      /Марҳамат/,
      "saqlangan til lotin matn kelsa ham o'zgarmaydi",
    );
    assert.match(await svc.handleRequest(req(930003, "Привет")), /Привет! .* фото или текстом/);
    assert.equal((await user(930003)).replyLang, "ru");
  },
);

test(
  "birinchi xabar formula bo'lsa til belgilanmaydi (dalil yo'q), keyingi matn belgilaydi",
  { skip },
  async () => {
    await fresh();
    await svc.handleRequest(req(930004, "x^2=4"));
    assert.equal((await user(930004)).replyLang, null);
    await prisma.aiJob.updateMany({ data: { status: "done" } });
    await svc.handleRequest(req(930004, "Привет"));
    assert.equal((await user(930004)).replyLang, "ru");
  },
);

test("masala: kvota sarflanadi, intent va router ish meta'siga yoziladi", { skip }, async () => {
  await fresh();
  const r = await svc.handleRequest(req(930005, "x^2-5x+6=0 ni yeching"));
  assert.match(r, /Qabul qilindi/);
  const j = (await jobs())[0];
  assert.equal(j.kind, "image_solve");
  const m = JSON.parse(j.meta);
  assert.deepEqual([m.intent, m.router], ["solve", "heuristic"]);
});

test(
  "unclear / off-topic: tushuntiruvchi javob, ish YARATILMAYDI (image_solve), kvota tegilmaydi",
  { skip },
  async () => {
    await fresh();
    assert.match(await svc.handleRequest(req(930006, "buni yechib ber")), /tushunmadim/);
    svc.guard.reset();
    assert.match(
      await svc.handleRequest(req(930006, "bugun ob-havo qanday bo'lar ekan")),
      /faqat matematika/,
    );
    assert.equal((await jobs()).filter((j) => j.kind === "image_solve").length, 0);
  },
);

test(
  "pluggable classifier: model intenti ishlatiladi, xarajat byudjetga yoziladi; xato bo'lsa heuristika; o'chiq xizmatda model chaqirilmaydi",
  { skip },
  async () => {
    await fresh();
    let calls = 0;
    svc.classifier = async () => {
      calls++;
      return { intent: "off_topic", confidence: 0.9, costUsd: 0.0007 };
    };
    assert.match(
      await svc.handleRequest(req(930007, "mening itim qaysi zotga mansub")),
      /faqat matematika/,
    );
    assert.equal(calls, 1);
    const j = (await jobs())[0];
    assert.equal(j.costUsd, 0.0007);
    assert.equal(JSON.parse(j.meta).source, "model");
    svc.guard.reset();
    svc.classifier = async () => {
      throw new Error("haiku down");
    };
    assert.match(await svc.handleRequest(req(930007, "Salom")), /Salom/);
    await fresh({ enabled: false });
    svc.classifier = async () => {
      calls++;
      return { intent: "chat" };
    };
    calls = 0;
    await svc.handleRequest(req(930008, "Salom"));
    assert.equal(calls, 0, "fail-closed: o'chiq xizmatda model chaqirilmaydi");
  },
);

test(
  "guard: 7-xabar to'xtatiladi, model/ish yo'q; takror -> pauza; pauzada jim",
  { skip },
  async () => {
    await fresh();
    let calls = 0;
    svc.classifier = async () => {
      calls++;
      return { intent: "chat" };
    };
    for (let i = 0; i < 6; i++)
      assert.match(await svc.handleRequest(req(930009, "salom")), /Salom|Sal/);
    assert.equal(calls, 6);
    const before7 = (await jobs()).length;
    const w = await svc.handleRequest(req(930009, "salom"));
    assert.match(w, /Sekinroq/);
    assert.equal(calls, 6, "bloklangan xabar modelga bormadi");
    assert.equal((await jobs()).length, before7, "bloklangan xabar ish yaratmadi");
    assert.equal(
      await svc.handleRequest(req(930009, "salom")),
      "",
      "5 s ichida takror ogohlantirish yo'q",
    );
  },
);

test(
  "guard: bitta faol ish — ikkinchi masala 'oldingi yechilmoqda', ish yaratilmaydi, kvota tegilmaydi",
  { skip },
  async () => {
    await fresh();
    assert.match(await svc.handleRequest(req(930010, "x+1=2 ni yeching")), /Qabul qilindi/);
    const r = await svc.handleRequest(req(930010, "x+2=3 ni yeching"));
    assert.match(r, /hali yechilmoqda/);
    assert.equal((await jobs()).length, 1);
  },
);

test(
  "guard: 10 MB dan katta rasm — yuklab olinmaydi, ish yo'q; 10 MB aniq o'tadi",
  { skip },
  async () => {
    await fresh();
    let dl = 0;
    svc.downloadFile = async () => {
      dl++;
    };
    const big = await svc.handleRequest(
      req(930011, "", { kind: "photo", fileId: "F", fileSize: 10 * 1024 * 1024 + 1 }),
    );
    assert.match(big, /10 MB/);
    assert.equal(dl, 0);
    assert.equal((await jobs()).length, 0);
    assert.match(
      await svc.handleRequest(
        req(930012, "", { kind: "photo", fileId: "F", fileSize: 10 * 1024 * 1024 }),
      ),
      /Qabul qilindi/,
    );
  },
);

test(
  "/til tugmasi: faqat ma'lum til qabul qilinadi; noma'lum foydalanuvchi va yomon kod hech narsani o'zgartirmaydi",
  { skip },
  async () => {
    await fresh();
    await svc.handleRequest(req(930013, "Salom"));
    const ok = await svc.handleCallback({ from: { id: 930013 }, data: "lang:ru" });
    assert.match(ok.edit, /русский/);
    assert.equal((await user(930013)).replyLang, "ru");
    for (const bad of ["lang:en", "lang:", "lang:uz_latn;drop", "lang:__proto__"]) {
      assert.equal(
        (await svc.handleCallback({ from: { id: 930013 }, data: bad })).toast,
        "Noma'lum til",
        bad,
      );
    }
    assert.equal((await user(930013)).replyLang, "ru");
    assert.match(
      (await svc.handleCallback({ from: { id: 999999999 }, data: "lang:ru" })).toast,
      /\/start/,
    );
    assert.equal(await user(999999999), null);
  },
);
