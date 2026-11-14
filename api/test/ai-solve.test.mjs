/** AiSolveService — haqiqiy SQLite, soxta quvur/Telegram (tarmoqsiz). */
import { test, before, after } from "node:test";
import assert from "node:assert";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";
import { AiQueueService } from "../dist/ai/ai-queue.service.js";
import { AiSolveService, parseEnvFile } from "../dist/ai/ai-solve.service.js";
import { SEED_DB } from "./_harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const skip = !existsSync(SEED_DB) && "seed DB yo'q";
let dir, prisma, queue, svc, sent;

before(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aisolve-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  const tables = new Set(raw.prepare("select name from sqlite_master where type='table'").all().map((r) => r.name));
  if (!tables.has("ai_jobs")) raw.exec(readFileSync(join(here, "..", "prisma", "migrations", "20261114150000_ai_quota", "migration.sql"), "utf8"));
  raw.close();
  prisma = new PrismaClient({ datasources: { db: { url: "file:" + db.replace(/\\/g, "/") } } });
  queue = new AiQueueService(prisma);
  process.env.AI_STORAGE_DIR = join(dir, "ai");
  svc = new AiSolveService(prisma, queue);
});
after(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const from = (id) => ({ id, first_name: "Ali", username: "ali" + id });
const req = (id, over = {}) => ({ from: from(id), chatId: id, messageId: 7, kind: "text", caption: "x^2=4 ni yeching", ...over });
const fresh = async (cfg = {}) => {
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true, ...cfg } });
  sent = [];
  svc.sendRich = async (chat, md, reply) => sent.push({ t: "rich", chat, md, reply });
  svc.sendText = async (chat, txt, reply) => sent.push({ t: "text", chat, txt, reply });
};

test("o'chiq (fail-closed): so'rov rad, ish yaratilmaydi", { skip }, async () => {
  await fresh({ enabled: false });
  assert.match(await svc.handleRequest(req(920001)), /yoqilmagan/);
  assert.equal(await prisma.aiJob.count(), 0);
});

test("matnli masala: qabul, foydalanuvchi yaratiladi, 3 bepul keyin limit xabari", { skip }, async () => {
  await fresh();
  const r1 = await svc.handleRequest(req(920002));
  assert.match(r1, /Qabul qilindi/);
  assert.match(r1, /<b>2<\/b>/, "2 ta qoldi");
  assert.ok(await prisma.user.findUnique({ where: { telegramId: "920002" } }));
  await svc.handleRequest(req(920002));
  await svc.handleRequest(req(920002));
  assert.match(await svc.handleRequest(req(920002)), /limit tugadi/);
  assert.equal(await prisma.aiJob.count(), 3);
});

test("rasm: yuklab olish xatosi -> ish failed (kvota qaytadi), foydalanuvchiga uzr", { skip }, async () => {
  await fresh();
  svc.downloadFile = async () => {
    throw new Error("download_failed");
  };
  const r = await svc.handleRequest(req(920003, { kind: "photo", fileId: "F1" }));
  assert.match(r, /qaytarildi/);
  const j = await prisma.aiJob.findFirst();
  assert.equal(j.status, "failed");
  assert.equal((await queue.usage((await prisma.user.findUnique({ where: { telegramId: "920003" } })).id)).remainingFree, 3);
});

test("rasm juda katta -> alohida xabar", { skip }, async () => {
  await fresh();
  svc.downloadFile = async () => {
    throw new Error("too_big");
  };
  assert.match(await svc.handleRequest(req(920004, { kind: "photo", fileId: "F2" })), /juda katta/);
});

test("worker: solved+verified -> rich yuboriladi, ish done, xarajat yoziladi, rasm o'chiriladi", { skip }, async () => {
  await fresh();
  svc.downloadFile = async (_id, dest) => writeFileSync(dest, "IMG");
  await svc.handleRequest(req(920005, { kind: "photo", fileId: "F3", caption: "yech" }));
  let gotImg = null;
  svc.runPipeline = async (img, cap) => {
    gotImg = img;
    assert.equal(cap, "yech");
    return { status: "solved", message: "# Yechim\n$$x=2$$", verified: true, cost_usd: 0.07, final_answer: "x=2" };
  };
  await svc.tick();
  await new Promise((r) => setTimeout(r, 50));
  const j = await prisma.aiJob.findFirst();
  assert.equal(j.status, "done");
  assert.equal(j.costUsd, 0.07);
  const meta = JSON.parse(j.meta);
  assert.equal(meta.final_answer, "x=2");
  assert.equal(meta.verified, true);
  assert.equal(meta.caption, "yech", "avvalgi meta saqlanadi");
  assert.deepEqual(sent.map((s) => s.t), ["rich"]);
  assert.equal(sent[0].reply, 7);
  assert.ok(gotImg && !existsSync(gotImg), "rasm ish tugagach o'chirilgan");
});

test("worker: tasdiqlanmagan yechim ogohlantirish bilan yuboriladi", { skip }, async () => {
  await fresh();
  await svc.handleRequest(req(920006));
  svc.runPipeline = async () => ({ status: "solved", message: "javob", verified: false, cost_usd: 0.1 });
  await svc.tick();
  await new Promise((r) => setTimeout(r, 50));
  assert.match(sent[0].md, /to'liq tasdiqlamadi/);
});

test("worker: aniqlashtirish kerak -> savol yuboriladi, urinish QAYTADI, xarajat byudjetda qoladi", { skip }, async () => {
  await fresh();
  await svc.handleRequest(req(920007));
  svc.runPipeline = async () => ({ status: "need_clarification", message: "Darajani yozing", cost_usd: 0.018 });
  await svc.tick();
  await new Promise((r) => setTimeout(r, 50));
  const j = await prisma.aiJob.findFirst();
  assert.equal(j.status, "failed");
  assert.equal(j.costUsd, 0.018);
  assert.equal(sent[0].t, "text");
  assert.match(sent[0].txt, /Darajani yozing/);
  assert.equal((await queue.usage(j.userId)).remainingFree, 3);
});

test("worker: quvur xatosi -> failed, uzr xabari, ichki xato foydalanuvchiga SIZMAYDI", { skip }, async () => {
  await fresh();
  await svc.handleRequest(req(920008));
  svc.runPipeline = async () => ({ status: "error", error: "SECRET internal trace", cost_usd: 0 });
  await svc.tick();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await prisma.aiJob.findFirst()).status, "failed");
  assert.ok(!JSON.stringify(sent).includes("SECRET"));
  assert.match(sent[0].txt, /Kechirasiz/);
});

test("claim: ikki worker bir ishni bir marta oladi (poyga yo'q)", { skip }, async () => {
  await fresh();
  await svc.handleRequest(req(920009));
  const rs = await Promise.all([svc.claim(), svc.claim(), svc.claim()]);
  assert.equal(rs.filter(Boolean).length, 1);
});

test("parseEnvFile: qiymatlar to'g'ri, izohlar tashlanadi", () => {
  assert.deepEqual(parseEnvFile('A=1\n# x\nB="2 3"\nCLAUDE_CODE_OAUTH_TOKEN=abc'), { A: "1", B: "2 3", CLAUDE_CODE_OAUTH_TOKEN: "abc" });
});

test("claim: rasmi hali yuklanmagan ish OLINMAYDI (poyga); rasm tushgach olinadi; matnli ish kutmaydi", { skip }, async () => {
  await fresh();
  let release;
  const gate = new Promise((r) => (release = r));
  svc.downloadFile = async (_id, dest) => {
    await gate; // yuklab olish davom etmoqda
    writeFileSync(dest, "IMG");
  };
  const pending = svc.handleRequest(req(920010, { kind: "photo", fileId: "F9" }));
  await new Promise((r) => setTimeout(r, 30)); // ish navbatda, rasm yo'q
  assert.equal(await svc.claim(), null, "rasm tayyor emas — olinmasin");
  release();
  await pending;
  const job = await svc.claim();
  assert.ok(job, "rasm tushgach olinadi");
  // matnli ish rasm kutmaydi
  await fresh();
  await svc.handleRequest(req(920011));
  assert.ok(await svc.claim());
});

test("claim: 2 daqiqadan eski rasmsiz ish baribir olinadi (osilib qolmasin) va image_missing bilan yopiladi", { skip }, async () => {
  await fresh();
  svc.downloadFile = async () => {};
  const u = await prisma.user.create({ data: { telegramId: "920012", fullName: "Old" } });
  await prisma.aiJob.create({ data: { userId: u.id, kind: "image_solve", meta: JSON.stringify({ kind: "photo", chatId: 1, messageId: 1, caption: "" }), createdAt: new Date(Date.now() - 5 * 60_000) } });
  await svc.tick();
  await new Promise((r) => setTimeout(r, 50));
  const j = await prisma.aiJob.findFirst({ where: { userId: u.id } });
  assert.equal(j.status, "failed");
  assert.equal(j.error, "image_missing");
});

test("tgCall: eskirgan ulanishda (fetch failed) qayta uriniladi va yuboriladi; HTTP xatosi qayta urinilmaydi", { skip }, async () => {
  const realFetch = globalThis.fetch;
  process.env.BOT_TOKEN = "123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN";
  const s2 = new AiSolveService(prisma, queue);
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls++;
      if (calls < 3) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "UND_ERR_SOCKET" } });
      return { json: async () => ({ ok: true }) };
    };
    await s2.sendText(5, "salom");
    assert.equal(calls, 3, "ikki marta yiqilib, 3-chisida yuborildi");
    calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return { json: async () => ({ ok: false, description: "Bad Request" }) };
    };
    await s2.sendText(5, "salom");
    assert.equal(calls, 1, "HTTP javobi (ok:false) qayta urinilmaydi");
    calls = 0;
    globalThis.fetch = async () => {
      calls++;
      throw new TypeError("fetch failed");
    };
    await assert.rejects(s2.sendText(5, "salom"), /fetch failed/);
    assert.equal(calls, 3, "3 urinishdan keyin xato ko'tariladi");
  } finally {
    globalThis.fetch = realFetch;
  }
});
