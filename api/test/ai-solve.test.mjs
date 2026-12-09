/** AiSolveService — haqiqiy SQLite, soxta quvur/Telegram (tarmoqsiz). */
import { test, beforeAll, afterAll } from "vitest";
import assert from "node:assert";
import {
  copyFileSync,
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
import { AiSolveService, parseEnvFile, shouldWarm } from "../dist/ai/ai-solve.service.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const skip = !existsSync(SEED_DB) && "seed DB yo'q";
let dir, prisma, queue, svc, sent;
const choices = [];

beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aisolve-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  const tables = new Set(
    raw
      .prepare("select name from sqlite_master where type='table'")
      .all()
      .map((r) => r.name),
  );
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

const from = (id) => ({ id, first_name: "Ali", username: "ali" + id });
const req = (id, over = {}) => ({
  from: from(id),
  chatId: id,
  messageId: 7,
  kind: "text",
  caption: "x^2=4 ni yeching",
  ...over,
});
const fresh = async (cfg = {}) => {
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true, ...cfg } });
  sent = [];
  svc.guard.reset();
  svc.sendRich = async (chat, md, reply) => sent.push({ t: "rich", chat, md, reply });
  svc.sendText = async (chat, txt, reply) => sent.push({ t: "text", chat, txt, reply });
  svc.sendDraft = async () => {};
  svc.runScan = async () => ({
    status: "scan",
    problems: [{ n: "1", title: "bitta masala" }],
    cost_usd: 0,
  });
  choices.length = 0;
  svc.sendChoice = async (chat, jobId, problems, reply) =>
    choices.push({ chat, jobId, problems, reply });
};

test("o'chiq (fail-closed): so'rov rad, ish yaratilmaydi", { skip }, async () => {
  await fresh({ enabled: false });
  assert.match(await svc.handleRequest(req(920001)), /yoqilmagan/);
  assert.equal(await prisma.aiJob.count(), 0);
});

test(
  "matnli masala: qabul, foydalanuvchi yaratiladi, 3 bepul keyin limit xabari",
  { skip },
  async () => {
    await fresh();
    const r1 = await svc.handleRequest(req(920002));
    assert.match(r1, /Qabul qilindi/);
    assert.match(r1, /<b>2<\/b>/, "2 ta qoldi");
    assert.ok(await prisma.user.findUnique({ where: { telegramId: "920002" } }));
    const finish = () =>
      prisma.aiJob.updateMany({ where: { status: "queued" }, data: { status: "done" } }); // 1 faol ish qoidasi (guard)
    await finish();
    await svc.handleRequest(req(920002));
    await finish();
    await svc.handleRequest(req(920002));
    await finish();
    await svc.handleRequest(req(920002));
    await finish();
    assert.match(await svc.handleRequest(req(920002)), /limit tugadi/);
    assert.equal(await prisma.aiJob.count(), 3);
  },
);

test(
  "rasm: yuklab olish xatosi -> ish failed (kvota qaytadi), foydalanuvchiga uzr",
  { skip },
  async () => {
    await fresh();
    svc.downloadFile = async () => {
      throw new Error("download_failed");
    };
    const r = await svc.handleRequest(req(920003, { kind: "photo", fileId: "F1" }));
    assert.match(r, /qaytarildi/);
    const j = await prisma.aiJob.findFirst();
    assert.equal(j.status, "failed");
    assert.equal(
      (await queue.usage((await prisma.user.findUnique({ where: { telegramId: "920003" } })).id))
        .remainingFree,
      3,
    );
  },
);

test("rasm juda katta -> alohida xabar", { skip }, async () => {
  await fresh();
  svc.downloadFile = async () => {
    throw new Error("too_big");
  };
  assert.match(await svc.handleRequest(req(920004, { kind: "photo", fileId: "F2" })), /juda katta/);
});

test(
  "worker: solved+verified -> rich yuboriladi, ish done, xarajat yoziladi, rasm o'chiriladi",
  { skip },
  async () => {
    await fresh();
    svc.downloadFile = async (_id, dest) => writeFileSync(dest, "IMG");
    await svc.handleRequest(req(920005, { kind: "photo", fileId: "F3", caption: "yech" }));
    let gotImg = null;
    svc.runPipeline = async (img, cap) => {
      gotImg = img;
      assert.equal(cap, "yech");
      return {
        status: "solved",
        message: "# Yechim\n$$x=2$$",
        verified: true,
        cost_usd: 0.07,
        final_answer: "x=2",
        escalated: true,
        models: { solve: "sonnet", verify: "opus" },
        style: "short",
      };
    };
    await svc.tick();
    await new Promise((r) => setTimeout(r, 50));
    const j = await prisma.aiJob.findFirst();
    assert.equal(j.status, "done");
    assert.equal(j.costUsd, 0.07);
    const meta = JSON.parse(j.meta);
    assert.equal(meta.final_answer, "x=2");
    assert.equal(meta.verified, true);
    assert.equal(meta.escalated, true, "eskalatsiya belgisi QA uchun saqlanadi");
    assert.deepEqual(meta.models, { solve: "sonnet", verify: "opus" });
    assert.equal(meta.style, "short");
    assert.equal(meta.caption, "yech", "avvalgi meta saqlanadi");
    assert.deepEqual(
      sent.map((s) => s.t),
      ["rich"],
    );
    assert.equal(sent[0].reply, 7);
    assert.ok(gotImg && !existsSync(gotImg), "rasm ish tugagach o'chirilgan");
  },
);

test("worker: tasdiqlanmagan yechim ogohlantirish bilan yuboriladi", { skip }, async () => {
  await fresh();
  await svc.handleRequest(req(920006));
  svc.runPipeline = async () => ({
    status: "solved",
    message: "javob",
    verified: false,
    cost_usd: 0.1,
  });
  await svc.tick();
  await new Promise((r) => setTimeout(r, 50));
  assert.match(sent[0].md, /to'liq tasdiqlamadi/);
});

test(
  "worker: aniqlashtirish kerak -> savol yuboriladi, urinish QAYTADI, xarajat byudjetda qoladi",
  { skip },
  async () => {
    await fresh();
    await svc.handleRequest(req(920007));
    svc.runPipeline = async () => ({
      status: "need_clarification",
      message: "Darajani yozing",
      cost_usd: 0.018,
    });
    await svc.tick();
    await new Promise((r) => setTimeout(r, 50));
    const j = await prisma.aiJob.findFirst();
    assert.equal(j.status, "failed");
    assert.equal(j.costUsd, 0.018);
    assert.equal(sent[0].t, "text");
    assert.match(sent[0].txt, /Darajani yozing/);
    assert.equal((await queue.usage(j.userId)).remainingFree, 3);
  },
);

test(
  "worker: quvur xatosi -> failed, uzr xabari, ichki xato foydalanuvchiga SIZMAYDI",
  { skip },
  async () => {
    await fresh();
    await svc.handleRequest(req(920008));
    svc.runPipeline = async () => ({
      status: "error",
      error: "SECRET internal trace",
      cost_usd: 0,
    });
    await svc.tick();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal((await prisma.aiJob.findFirst()).status, "failed");
    assert.ok(!JSON.stringify(sent).includes("SECRET"));
    assert.match(sent[0].txt, /Kechirasiz/);
  },
);

test("claim: ikki worker bir ishni bir marta oladi (poyga yo'q)", { skip }, async () => {
  await fresh();
  await svc.handleRequest(req(920009));
  const rs = await Promise.all([svc.claim(), svc.claim(), svc.claim()]);
  assert.equal(rs.filter(Boolean).length, 1);
});

test("parseEnvFile: qiymatlar to'g'ri, izohlar tashlanadi", () => {
  assert.deepEqual(parseEnvFile('A=1\n# x\nB="2 3"\nCLAUDE_CODE_OAUTH_TOKEN=abc'), {
    A: "1",
    B: "2 3",
    CLAUDE_CODE_OAUTH_TOKEN: "abc",
  });
});

test(
  "claim: rasmi hali yuklanmagan ish OLINMAYDI (poyga); rasm tushgach olinadi; matnli ish kutmaydi",
  { skip },
  async () => {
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
  },
);

test(
  "claim: 2 daqiqadan eski rasmsiz ish baribir olinadi (osilib qolmasin) va image_missing bilan yopiladi",
  { skip },
  async () => {
    await fresh();
    svc.downloadFile = async () => {};
    const u = await prisma.user.create({ data: { telegramId: "920012", fullName: "Old" } });
    await prisma.aiJob.create({
      data: {
        userId: u.id,
        kind: "image_solve",
        meta: JSON.stringify({ kind: "photo", chatId: 1, messageId: 1, caption: "" }),
        createdAt: new Date(Date.now() - 5 * 60_000),
      },
    });
    await svc.tick();
    await new Promise((r) => setTimeout(r, 50));
    const j = await prisma.aiJob.findFirst({ where: { userId: u.id } });
    assert.equal(j.status, "failed");
    assert.equal(j.error, "image_missing");
  },
);

test(
  "tgCall: eskirgan ulanishda (fetch failed) qayta uriniladi va yuboriladi; HTTP xatosi qayta urinilmaydi",
  { skip },
  async () => {
    const realFetch = globalThis.fetch;
    process.env.BOT_TOKEN = "123456:TESTTOKENTESTTOKENTESTTOKENTESTTOKEN";
    const s2 = new AiSolveService(prisma, queue);
    let calls = 0;
    try {
      globalThis.fetch = async () => {
        calls++;
        if (calls < 3)
          throw Object.assign(new TypeError("fetch failed"), { cause: { code: "UND_ERR_SOCKET" } });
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
  },
);

test(
  "qabul xabari: navbatda oldinda ishlar bo'lsa o'rin va taxminiy vaqt ko'rsatiladi",
  { skip },
  async () => {
    await fresh();
    svc.downloadFile = async () => {};
    const first = await svc.handleRequest(req(920020));
    assert.match(first, /1–2 daqiqada/, "oldinda ish yo'q");
    assert.ok(!/Navbatda/.test(first));
    const second = await svc.handleRequest(req(920021));
    assert.match(second, /Navbatda 2-o'rindasiz/);
    await svc.handleRequest(req(920022));
    await svc.handleRequest(req(920023));
    const fifth = await svc.handleRequest(req(920024));
    assert.match(fifth, /Navbatda 5-o'rindasiz, taxminan (\d+)–(\d+) daqiqa/);
    const m = fifth.match(/taxminan (\d+)–(\d+)/);
    assert.ok(
      Number(m[1]) >= 3,
      "5-o'rin uchun taxminiy vaqt kamida 3 daqiqa (ahead=4, 2 parallel, ~90 s)",
    );
  },
);

test(
  "bosqich ko'rsatkichi: quvur @@STAGE bersa draft yangilanadi; ish tugagach to'xtaydi; draft xatosi ishni BUZMAYDI",
  { skip },
  async () => {
    await fresh();
    await svc.handleRequest(req(920030));
    const drafts = [];
    svc.sendDraft = async (chat, id, text) => {
      drafts.push({ chat, id, text });
      if (drafts.length === 2) throw new Error("draft_unsupported"); // xato e'tiborsiz qoladi
    };
    svc.runPipeline = async (_img, _cap, onStage) => {
      onStage("solve");
      onStage("verify");
      return {
        status: "solved",
        message: "javob",
        verified: true,
        cost_usd: 0.05,
        final_answer: "x",
      };
    };
    await svc.tick();
    await new Promise((r) => setTimeout(r, 80));
    const j = await prisma.aiJob.findFirst();
    assert.equal(j.status, "done", "draft xatosi ishni yiqitmadi");
    assert.equal(drafts[0].text, "", "boshida bo'sh matn = 'Thinking…'");
    assert.ok(
      drafts.some((d) => /yechilmoqda/.test(d.text)) &&
        drafts.some((d) => /tekshirilmoqda/.test(d.text)),
    );
    assert.ok(
      drafts.every((d) => d.id !== 0 && d.id === drafts[0].id),
      "draft_id nolga teng emas va bir xil (animatsiya)",
    );
    const n = drafts.length;
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(drafts.length, n, "tugagach yangilanish to'xtagan");
  },
);

// ───────── ko'p masalali rasm: skaner + tanlov ─────────
const photoReq = (id, over = {}) => req(id, { kind: "photo", fileId: "FX", caption: "", ...over });
const withImage = () => {
  svc.downloadFile = async (_id, dest) => writeFileSync(dest, "IMG");
};
const twoProblems = [
  { n: "55", title: "kesik piramida" },
  { n: "56", title: "yon sirt" },
];

test(
  "skaner: 2+ masala -> ish 'awaiting', tanlov so'raladi, rasm SAQLANADI, quvur chaqirilmaydi, skaner xarajati yoziladi",
  { skip },
  async () => {
    await fresh();
    withImage();
    svc.runScan = async () => ({ status: "scan", problems: twoProblems, cost_usd: 0.03 });
    let pipeline = 0;
    svc.runPipeline = async () => (
      pipeline++,
      { status: "solved", message: "x", verified: true, cost_usd: 0.1 }
    );
    await svc.handleRequest(photoReq(920040));
    await svc.tick();
    await new Promise((r) => setTimeout(r, 60));
    const j = await prisma.aiJob.findFirst();
    assert.equal(j.status, "awaiting");
    assert.equal(j.costUsd, 0.03);
    assert.equal(pipeline, 0, "tanlovgacha qimmat quvur ishlamaydi");
    assert.equal(choices.length, 1);
    assert.equal(choices[0].problems.length, 2);
    assert.ok(existsSync(svc.imagePath(j.id)), "tanlovni kutayotganda rasm saqlanadi");
    assert.equal(
      (await queue.usage(j.userId)).remainingFree,
      2,
      "awaiting ham bepul urinishni band qiladi",
    );
  },
);

test(
  "tanlov: egasi bosadi -> 'queued', quvurga 'Faqat 55 raqamli masalani yeching', xarajat = skaner + quvur",
  { skip },
  async () => {
    await fresh();
    withImage();
    svc.runScan = async () => ({ status: "scan", problems: twoProblems, cost_usd: 0.03 });
    await svc.handleRequest(photoReq(920041));
    await svc.tick();
    await new Promise((r) => setTimeout(r, 60));
    const j = await prisma.aiJob.findFirst();
    const r1 = await svc.handleCallback({ from: { id: 920041 }, data: `ai:${j.id}:0` });
    assert.match(r1.edit, /<b>55<\/b>-masala/);
    assert.equal((await prisma.aiJob.findUnique({ where: { id: j.id } })).status, "queued");
    const r2 = await svc.handleCallback({ from: { id: 920041 }, data: `ai:${j.id}:1` });
    assert.match(r2.toast, /muddati o'tgan|allaqachon/, "ikki marta bosish bir marta ishlaydi");
    let gotCaption;
    svc.runScan = async () => {
      throw new Error("tanlangandan keyin qayta skaner qilinmaydi");
    };
    svc.runPipeline = async (_img, cap) => {
      gotCaption = cap;
      return {
        status: "solved",
        message: "yechim",
        verified: true,
        cost_usd: 0.1,
        final_answer: "A",
      };
    };
    await svc.tick();
    await new Promise((r) => setTimeout(r, 80));
    assert.match(gotCaption, /Faqat 55 raqamli masalani yeching/);
    const done = await prisma.aiJob.findUnique({ where: { id: j.id } });
    assert.equal(done.status, "done");
    assert.ok(Math.abs(done.costUsd - 0.13) < 1e-9, `jami xarajat ${done.costUsd}`);
    assert.ok(!existsSync(svc.imagePath(j.id)), "tugagach rasm o'chirilgan");
  },
);

test(
  "tanlov: 'Hammasini yechish' -> qo'shimcha cheklov yo'q; 'Bekor' -> failed, urinish qaytadi, rasm o'chadi",
  { skip },
  async () => {
    await fresh();
    withImage();
    svc.runScan = async () => ({ status: "scan", problems: twoProblems, cost_usd: 0.03 });
    await svc.handleRequest(photoReq(920042));
    await svc.tick();
    await new Promise((r) => setTimeout(r, 60)); // 1 faol ish qoidasi: birinchisi "awaiting" bo'lgach ikkinchisi qabul qilinadi
    await svc.handleRequest(photoReq(920042));
    await svc.tick();
    await new Promise((r) => setTimeout(r, 60));
    const [a, b] = await prisma.aiJob.findMany({ orderBy: { createdAt: "asc" } });
    await svc.handleCallback({ from: { id: 920042 }, data: `ai:${a.id}:all` });
    let cap = null;
    svc.runPipeline = async (_i, c) => (
      (cap = c),
      { status: "solved", message: "ok", verified: true, cost_usd: 0.1 }
    );
    const c = await svc.handleCallback({ from: { id: 920042 }, data: `ai:${b.id}:cancel` });
    assert.match(c.edit, /Bekor qilindi/);
    await svc.tick();
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(!/Faqat/.test(cap ?? ""), "'hammasi' tanlovida cheklov yo'q");
    assert.equal((await prisma.aiJob.findUnique({ where: { id: b.id } })).status, "failed");
    assert.ok(!existsSync(svc.imagePath(b.id)));
  },
);

test(
  "tanlov xavfsizligi: begona foydalanuvchi, noto'g'ri data, mavjud bo'lmagan indeks — hech narsa o'zgarmaydi",
  { skip },
  async () => {
    await fresh();
    withImage();
    svc.runScan = async () => ({ status: "scan", problems: twoProblems, cost_usd: 0.03 });
    await svc.handleRequest(photoReq(920043));
    await svc.tick();
    await new Promise((r) => setTimeout(r, 60));
    const j = await prisma.aiJob.findFirst();
    await svc.handleRequest(req(920044)); // boshqa foydalanuvchi yaratildi
    assert.match(
      (await svc.handleCallback({ from: { id: 920044 }, data: `ai:${j.id}:0` })).toast,
      /muddati o'tgan/,
      "begona foydalanuvchi",
    );
    assert.match(
      (await svc.handleCallback({ from: { id: 920043 }, data: "ai:xxx:0" })).toast,
      /Noma'lum/,
    );
    assert.match(
      (await svc.handleCallback({ from: { id: 920043 }, data: `ai:${j.id}:7` })).toast,
      /Noma'lum tanlov/,
    );
    assert.equal((await prisma.aiJob.findUnique({ where: { id: j.id } })).status, "awaiting");
  },
);

test(
  "tanlov muddati o'tsa (15 daq) ish yopiladi, urinish qaytadi, rasm o'chadi",
  { skip },
  async () => {
    await fresh();
    withImage();
    svc.runScan = async () => ({ status: "scan", problems: twoProblems, cost_usd: 0.03 });
    await svc.handleRequest(photoReq(920045));
    await svc.tick();
    await new Promise((r) => setTimeout(r, 60));
    const j = await prisma.aiJob.findFirst();
    assert.equal(await svc.expireAwaiting(new Date()), 0, "hali muddati o'tmagan");
    assert.equal(await svc.expireAwaiting(new Date(Date.now() + 16 * 60_000)), 1);
    const f = await prisma.aiJob.findUnique({ where: { id: j.id } });
    assert.equal(f.status, "failed");
    assert.equal(f.error, "choice_timeout");
    assert.ok(!existsSync(svc.imagePath(j.id)));
    assert.equal((await queue.usage(j.userId)).remainingFree, 3);
  },
);

test(
  "skaner: bitta masala -> darhol yechiladi (skaner xarajati qo'shiladi); raqamli izoh skanerni o'tkazib yuboradi; skaner xatosi yechishni to'xtatmaydi",
  { skip },
  async () => {
    await fresh();
    withImage();
    svc.runScan = async () => ({
      status: "scan",
      problems: [{ n: "1", title: "yagona" }],
      cost_usd: 0.02,
    });
    svc.runPipeline = async () => ({
      status: "solved",
      message: "ok",
      verified: true,
      cost_usd: 0.1,
      final_answer: "A",
    });
    await svc.handleRequest(photoReq(920046));
    await svc.tick();
    await new Promise((r) => setTimeout(r, 80));
    let j = await prisma.aiJob.findFirst();
    assert.equal(j.status, "done");
    assert.ok(Math.abs(j.costUsd - 0.12) < 1e-9);
    assert.equal(choices.length, 0);

    await fresh();
    withImage();
    let scanCalls = 0;
    svc.runScan = async () => (
      scanCalls++,
      { status: "scan", problems: twoProblems, cost_usd: 0.03 }
    );
    svc.runPipeline = async () => ({
      status: "solved",
      message: "ok",
      verified: true,
      cost_usd: 0.1,
    });
    await svc.handleRequest(photoReq(920047, { caption: "2-masalani yeching" }));
    await svc.tick();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(scanCalls, 0, "izohda raqam bor — foydalanuvchi o'zi tanlagan");
    assert.equal((await prisma.aiJob.findFirst()).status, "done");

    await fresh();
    withImage();
    svc.runScan = async () => {
      throw new Error("scan_down");
    };
    svc.runPipeline = async () => ({
      status: "solved",
      message: "ok",
      verified: true,
      cost_usd: 0.1,
    });
    await svc.handleRequest(photoReq(920048));
    await svc.tick();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(
      (await prisma.aiJob.findFirst()).status,
      "done",
      "skaner yiqilsa ham yechiladi (fail-open)",
    );
  },
);

test(
  "cleanProblems: rasm ichidagi (model chiqargan) matn tozalanadi — HTML/belgilar/uzunlik",
  { skip },
  async () => {
    const c = svc.cleanProblems([
      { n: "<b>55</b>;DROP", title: "<script>alert(1)</script>\nyon\r sirt & x" },
      { n: "", title: "y".repeat(200) },
      null,
    ]);
    assert.equal(c[0].n, "b55bDROP".slice(0, 12).replace(/[^\p{L}\p{N}.)(\-]/gu, ""));
    assert.ok(!/[<>&\n\r]/.test(c[0].title));
    assert.equal(c[1].n, "2", "belgisiz — o'rni");
    assert.equal(c[1].title.length, 60);
    assert.equal(c[2].n, "3");
    assert.equal(
      svc.cleanProblems(Array.from({ length: 20 }, (_, i) => ({ n: String(i), title: "t" })))
        .length,
      8,
      "ko'pi bilan 8 tugma",
    );
  },
);

// ───────── kesh isitish ─────────
test("shouldWarm: faqat yoqilgan, ishsiz va 50 daqiqa bo'sh turganda", () => {
  const base = {
    enabled: true,
    running: 0,
    now: 1_000_000_000,
    lastActivity: 1_000_000_000 - 51 * 60_000,
  };
  assert.equal(shouldWarm(base), true);
  assert.equal(
    shouldWarm({ ...base, lastActivity: base.now - 49 * 60_000 }),
    false,
    "49 daqiqa — hali issiq",
  );
  assert.equal(shouldWarm({ ...base, running: 1 }), false, "ish ketayotganda isitilmaydi");
  assert.equal(shouldWarm({ ...base, enabled: false }), false, "xizmat o'chiq — pul sarflanmaydi");
});

test(
  "warmTick: yaqinda ish bo'lsa o'tkazadi; bo'sh turganda isitadi; 50 daqiqa ichida qayta isitmaydi; o'chiqda ishlamaydi",
  { skip },
  async () => {
    await fresh();
    let warms = 0;
    svc.runWarm = async () => (
      warms++,
      {
        status: "warm",
        cost_usd: 0.009,
        calls: [{ stage: "solve", cache_read: 8000, cache_create: 0, cost: 0.003 }],
      }
    );
    const u = await prisma.user.create({ data: { telegramId: "920060", fullName: "W" } });
    const now = Date.now();
    await prisma.aiJob.create({
      data: {
        userId: u.id,
        kind: "image_solve",
        status: "done",
        createdAt: new Date(now - 10 * 60_000),
        finishedAt: new Date(now - 9 * 60_000),
      },
    });
    svc.lastWarmAt = 0;
    assert.equal(await svc.warmTick(now), "skip", "10 daqiqa oldin ish bo'lgan");
    assert.equal(warms, 0);
    assert.equal(await svc.warmTick(now + 30 * 60_000), "skip", "39 daqiqa bo'sh: hali issiq");
    assert.equal(warms, 0);
    assert.equal(await svc.warmTick(now + 45 * 60_000), "warmed", "54 daqiqa bo'sh turdi");
    assert.equal(warms, 1);
    assert.equal(
      await svc.warmTick(now + 46 * 60_000),
      "skip",
      "yangi isitishdan keyin darhol qayta isitilmaydi",
    );
    assert.equal(await svc.warmTick(now + 100 * 60_000), "warmed", "isitishdan 55 daqiqa o'tdi");
    assert.equal(warms, 2);
    await prisma.aiJob.create({ data: { userId: u.id, kind: "image_solve", status: "running" } });
    assert.equal(await svc.warmTick(now + 200 * 60_000), "busy", "ish ketayotganda isitilmaydi");
    await prisma.aiJob.deleteMany({});
    await prisma.aiConfig.update({ where: { id: "singleton" }, data: { enabled: false } });
    assert.equal(await svc.warmTick(now + 400 * 60_000), "disabled");
    assert.equal(warms, 2, "o'chiq xizmatda pul sarflanmadi");
  },
);
