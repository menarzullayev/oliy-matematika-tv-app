/**
 * [workstream E] intent dispatch: Haiku router adapter, explain / create jobs, per-intent limits through the service,
 * safety nets (personal dose redirect, 15-word quote cap, study-draft-only thesis files). Real SQLite, FAKE model/Telegram.
 */
import { test, beforeAll, afterAll } from "vitest";
import assert from "node:assert";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "../prisma/client-options.cjs";
import { AiQueueService } from "../dist/ai/ai-queue.service.js";
import { AiSolveService } from "../dist/ai/ai-solve.service.js";
import { routeMessage } from "../dist/ai/application/router.js";
import {
  checkCreateResult,
  cleanOldDocs,
  clampPages,
  isPersonalDose,
  isRestrictedRequest,
  makePythonClassifier,
  parsePages,
  trimQuotes,
} from "../dist/ai/application/intent-run.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
let dir, prisma, svc, queue;
const sent = [];
const docs = [];

beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aiintent-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  ensureAiSchema(raw);
  raw.close();
  prisma = new PrismaClient(prismaOptions("file:" + db.replace(/\\/g, "/")));
  process.env.AI_STORAGE_DIR = join(dir, "ai");
  queue = new AiQueueService(prisma);
  svc = new AiSolveService(prisma, queue);
});
afterAll(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const req = (id, caption, over = {}) => ({
  from: { id, first_name: "Ali" },
  chatId: id,
  messageId: 7,
  kind: "text",
  caption,
  ...over,
});
const fresh = async (cfg = {}) => {
  await prisma.aiJob.deleteMany({});
  await prisma.aiConfig.deleteMany({});
  await prisma.aiConfig.create({ data: { enabled: true, ...cfg } });
  svc.guard.reset();
  // stand-in for the Haiku router: keyword verdicts for explain/create, null (= "no opinion", heuristic decides) otherwise
  svc.classifier = async ({ text }) => {
    if (/referat|taqdimot|diplom|kurs ishi|maqola/i.test(text))
      return { intent: "create", confidence: 0.95 };
    if (/tushuntir|nima|nega|degani|объясн/i.test(text))
      return { intent: "explain", confidence: 0.95 };
    return null;
  };
  svc.downloadFile = async () => {};
  sent.length = 0;
  docs.length = 0;
  svc.sendRich = async (chat, md, reply) => sent.push({ t: "rich", chat, md, reply });
  svc.sendText = async (chat, txt, reply) => sent.push({ t: "text", chat, txt, reply });
  svc.sendDocument = async (chat, path, caption) => docs.push({ chat, path, caption });
  svc.sendDraft = async () => {};
};
const jobs = (kind) =>
  prisma.aiJob.findMany({ where: kind ? { kind } : {}, orderBy: { createdAt: "asc" } });
/** Marks everything finished so the one-active-job guard does not interfere with limit tests. */
const settle = async () => {
  await prisma.aiJob.updateMany({
    where: { status: { in: ["queued", "running"] } },
    data: { status: "done" },
  });
  svc.guard.reset();
};
/** Runs the next queued job through the real worker path. */
const work = async () => {
  const j = await svc.claim();
  assert.ok(j, "a queued job exists");
  await svc.process(j);
  return j;
};

// ───────────── pure helpers ─────────────

test("parsePages: bet/sahifa/стр/slayd numbers, default 5, clamp 1..20 (NEGATIVE: 100, 0, junk)", () => {
  assert.equal(parsePages("Fotosintez haqida referat, 8 bet"), 8);
  assert.equal(parsePages("реферат 12 стр"), 12);
  assert.equal(parsePages("taqdimot 15 slayd"), 15);
  assert.equal(parsePages("referat 100 bet"), 20);
  assert.equal(parsePages("referat 0 bet"), 5);
  assert.equal(parsePages("referat yoz"), 5);
  assert.equal(clampPages(NaN), 5);
  assert.equal(clampPages(-3), 5);
  assert.equal(clampPages(21), 20);
  assert.equal(clampPages(20), 20);
});

test("isPersonalDose: personal dose questions yes, general pharmacology no", () => {
  for (const t of [
    "Paracetamol necha mg ichsam bo'ladi?",
    "Сколько мг ибупрофена мне пить",
    "how many mg should I take",
    "Какую дозу дать ребенку",
  ])
    assert.equal(isPersonalDose(t), true, t);
  for (const t of ["Dori dozasi nima?", "Fotosintez nima?", "Antibiotik qanday ishlaydi"])
    assert.equal(isPersonalDose(t), false, t);
});

test("trimQuotes: quote > 15 words is cut to 15 (copyright), short quote and plain text untouched", () => {
  const long = Array.from({ length: 30 }, (_, i) => `so'z${i}`).join(" ");
  const [out, n] = trimQuotes(`Muallif yozgan: «${long}» deydi.`);
  assert.equal(n, 1);
  assert.ok(out.includes("so'z14…»") && !out.includes("so'z15"));
  const short = "«qisqa iqtibos bor»";
  assert.deepEqual(trimQuotes(`a ${short} b`), [`a ${short} b`, 0]);
  assert.deepEqual(trimQuotes(`"${long}"`)[1], 1);
  assert.deepEqual(trimQuotes("iqtibossiz matn"), ["iqtibossiz matn", 0]);
});

test("isRestrictedRequest: diploma / kurs ishi / maqola in 3 languages; ordinary referat is not", () => {
  for (const t of [
    "diplom ishi yoz",
    "kurs ishi kerak",
    "ilmiy maqola yozib ber",
    "курсовая по физике",
    "дипломная работа",
    "write my thesis",
    "статья для журнала",
  ])
    assert.equal(isRestrictedRequest(t), true, t);
  for (const t of ["Fotosintez haqida referat 8 bet", "taqdimot yoz", "essay about sun"])
    assert.equal(isRestrictedRequest(t), false, t);
});

test("makePythonClassifier: success, error status, garbage and throw all end in a usable result or null (heuristic fallback)", async () => {
  const calls = [];
  const ok = makePythonClassifier(async (args, ms) => {
    calls.push({ args, ms });
    return {
      status: "route",
      intent: "explain",
      confidence: 0.9,
      cost_usd: 0.0006,
      model: "haiku",
    };
  });
  const r = await ok({ text: "-5x nega kerak", hasImage: false });
  assert.deepEqual(r, { intent: "explain", confidence: 0.9, costUsd: 0.0006, model: "haiku" });
  assert.deepEqual(calls[0].args.slice(0, 3), ["-m", "aisolver.product", "--route"]);
  assert.equal(
    calls[0].args[3],
    "--text=-5x nega kerak",
    "one token: a leading '-' is not parsed as an option",
  );
  assert.ok(calls[0].ms <= 30_000);
  assert.equal(
    await makePythonClassifier(async () => ({ status: "error", error: "x" }))({
      text: "a",
      hasImage: false,
    }),
    null,
  );
  assert.equal(await makePythonClassifier(async () => null)({ text: "a", hasImage: false }), null);
  assert.equal(
    await makePythonClassifier(async () => ({ status: "route" }))({ text: "a", hasImage: false }),
    null,
  );
  assert.equal(
    await makePythonClassifier(async () => {
      throw new Error("spawn");
    })({ text: "a", hasImage: false }),
    null,
  );
  // through routeMessage: error -> heuristic decides, cost 0
  const res = await routeMessage(
    { text: "x^2-5x+6=0 ni yeching", hasImage: false },
    makePythonClassifier(async () => ({ status: "error" })),
  );
  assert.deepEqual([res.intent, res.source, res.costUsd], ["solve", "heuristic", 0]);
});

test("checkCreateResult: study draft rules (NEGATIVE: non-draft diploma, wrong kind, outside path, too long, bad type)", () => {
  const out = mkdtempSync(join(tmpdir(), "chk-"));
  try {
    const f = join(out, "a.docx");
    writeFileSync(f, "x");
    const ok = { status: "ok", files: [f], kind: "referat", restricted: false, pages: 8 };
    assert.deepEqual(checkCreateResult("referat 8 bet", ok, out), { ok: true, path: f });
    assert.deepEqual(
      checkCreateResult("diplom ishi", { ...ok, kind: "diplom", restricted: true, pages: 4 }, out),
      { ok: true, path: f },
    );
    // thesis request but the pipeline returned a "finished" document
    assert.equal(
      checkCreateResult(
        "diplom ishi yoz",
        { ...ok, kind: "diplom", restricted: false, pages: 4 },
        out,
      ).reason,
      "not_draft",
    );
    assert.equal(
      checkCreateResult("diplom ishi yoz", { ...ok, kind: "referat", restricted: false }, out)
        .reason,
      "not_draft",
    );
    assert.equal(
      checkCreateResult("kurs ishi", { ...ok, kind: "kurs_ishi", restricted: false }, out).reason,
      "not_draft",
    );
    assert.equal(
      checkCreateResult("maqola", { ...ok, kind: "maqola", restricted: true, pages: 15 }, out)
        .reason,
      "draft_too_long",
    );
    assert.equal(checkCreateResult("referat", { ...ok, pages: 25 }, out).reason, "too_long");
    assert.equal(
      checkCreateResult("referat", { ...ok, files: [join(tmpdir(), "elsewhere.docx")] }, out)
        .reason,
      "path_outside",
    );
    assert.equal(
      checkCreateResult("referat", { ...ok, files: [join(out, "..", "x.docx")] }, out).reason,
      "path_outside",
    );
    writeFileSync(join(out, "a.exe"), "x");
    assert.equal(
      checkCreateResult("referat", { ...ok, files: [join(out, "a.exe")] }, out).reason,
      "bad_type",
    );
    assert.equal(
      checkCreateResult("referat", { ...ok, files: [join(out, "missing.docx")] }, out).reason,
      "file_missing",
    );
    assert.equal(checkCreateResult("referat", { ...ok, files: [] }, out).reason, "no_file");
    assert.equal(checkCreateResult("referat", { ...ok, status: "error" }, out).reason, "not_ok");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("cleanOldDocs: removes files older than the TTL only; keeps fresh ones; drops empty job dirs; ignores missing dir", () => {
  const root = mkdtempSync(join(tmpdir(), "docs-"));
  try {
    assert.equal(cleanOldDocs(join(root, "nope"), 1000), 0);
    mkdirSync(join(root, "j1"));
    mkdirSync(join(root, "j2"));
    const old = join(root, "j1", "old.docx");
    const fresh = join(root, "j2", "new.docx");
    writeFileSync(old, "x");
    writeFileSync(fresh, "x");
    const now = Date.now();
    utimesSync(old, new Date(now - 8 * 86_400_000), new Date(now - 8 * 86_400_000));
    assert.equal(cleanOldDocs(root, 7 * 86_400_000, now), 1);
    assert.equal(existsSync(old), false);
    assert.equal(existsSync(join(root, "j1")), false, "empty job dir removed");
    assert.equal(existsSync(fresh), true);
    assert.equal(cleanOldDocs(root, 7 * 86_400_000, now), 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ───────────── dispatch through the service ─────────────

test(
  "dispatch: explain / create texts go to their own job kinds with intent + lang in meta; plain math stays solve",
  { skip },
  async () => {
    await fresh();
    const a = await svc.handleRequest(req(940001, "Fotosintez nima? Tushuntirib bering"));
    assert.match(a, /tushuntirish qoldi/);
    assert.equal((await jobs("explain")).length, 1);
    await settle();
    const b = await svc.handleRequest(req(940001, "Fotosintez haqida referat tuzib ber, 8 bet"));
    assert.match(b, /Hujjat/);
    const cj = (await jobs("create"))[0];
    assert.equal(JSON.parse(cj.meta).intent, "create");
    assert.equal(JSON.parse(cj.meta).lang, "uz_latn");
    await settle();
    assert.match(await svc.handleRequest(req(940001, "x^2-5x+6=0 ni yeching")), /Qabul qilindi/);
    assert.equal((await jobs("image_solve")).length, 1);
  },
);

test(
  "model router wired: classifier verdict dispatches, its cost lands in the budget as kind=router rows (task AND non-task)",
  { skip },
  async () => {
    await fresh();
    svc.classifier = makePythonClassifier(async () => ({
      status: "route",
      intent: "explain",
      confidence: 0.95,
      cost_usd: 0.0006,
      model: "haiku",
    }));
    await svc.handleRequest(req(940002, "bu nima degani"));
    assert.equal((await jobs("explain")).length, 1, "model said explain");
    const rows = await jobs("router");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].costUsd, 0.0006);
    assert.equal(rows[0].error, "router_cost");
    await settle();
    svc.classifier = makePythonClassifier(async () => ({
      status: "route",
      intent: "chat",
      confidence: 0.99,
      cost_usd: 0.0004,
    }));
    await svc.handleRequest(req(940002, "salom do'stim qalaysan"));
    const all = await jobs("router");
    assert.equal(all.length, 2);
    assert.ok(
      Math.abs(all.reduce((s, r) => s + r.costUsd, 0) - 0.001) < 1e-9,
      "both router costs recorded",
    );
    // the monthly budget sees them
    const agg = await prisma.aiJob.aggregate({
      _sum: { costUsd: true },
      where: { status: { in: ["done", "failed"] } },
    });
    assert.ok(agg._sum.costUsd >= 0.001);
  },
);

test("router failure falls back to the heuristic (no crash, no cost row)", { skip }, async () => {
  await fresh();
  svc.classifier = makePythonClassifier(async () => {
    throw new Error("haiku down");
  });
  assert.match(await svc.handleRequest(req(940003, "x^2-5x+6=0 ni yeching")), /Qabul qilindi/);
  assert.equal((await jobs("router")).length, 0);
});

test(
  "limits through the service: explain 5/day (6th denied), create 1/day, solve unaffected; Uzbek messages",
  { skip },
  async () => {
    await fresh();
    for (let i = 0; i < 5; i++) {
      assert.match(
        await svc.handleRequest(req(940004, "Fotosintez nima? tushuntir")),
        /Qabul qilindi/,
      );
      await settle();
    }
    assert.match(
      await svc.handleRequest(req(940004, "Fotosintez nima? tushuntir")),
      /limit tugadi: kuniga 5 ta tushuntirish/,
    );
    assert.equal((await jobs("explain")).length, 5);
    // create: 1 then denied
    assert.match(
      await svc.handleRequest(req(940004, "referat tuzib ber suv haqida")),
      /Qabul qilindi/,
    );
    await settle();
    assert.match(
      await svc.handleRequest(req(940004, "referat tuzib ber suv haqida")),
      /kuniga 1 ta hujjat/,
    );
    // solve still has its own 3
    assert.match(await svc.handleRequest(req(940004, "x+1=2 ni yeching")), /Qabul qilindi/);
  },
);

test(
  "solve limit stays 3/day with its own Uzbek message (existing behaviour kept)",
  { skip },
  async () => {
    await fresh();
    for (let i = 0; i < 3; i++) {
      assert.match(await svc.handleRequest(req(940005, "x+1=2 ni yeching")), /Qabul qilindi/);
      await settle();
    }
    assert.match(
      await svc.handleRequest(req(940005, "x+1=2 ni yeching")),
      /limit tugadi: kuniga 3 ta yechim/,
    );
  },
);

test(
  "failed explain/create attempts are refunded (not counted); a failed attempt does not burn the limit",
  { skip },
  async () => {
    await fresh();
    await svc.handleRequest(req(940006, "referat tuzib ber suv haqida"));
    await prisma.aiJob.updateMany({ where: { kind: "create" }, data: { status: "failed" } });
    svc.guard.reset();
    assert.match(
      await svc.handleRequest(req(940006, "referat tuzib ber suv haqida")),
      /Qabul qilindi/,
    );
  },
);

test(
  "admins are not limited by the daily intent limits (monthly budget still applies)",
  { skip },
  async () => {
    await fresh();
    await prisma.user.create({ data: { telegramId: "940007", fullName: "Adm", role: "admin" } });
    for (let i = 0; i < 3; i++) {
      assert.match(
        await svc.handleRequest(req(940007, "referat tuzib ber suv haqida")),
        /Qabul qilindi/,
      );
      await settle();
    }
    assert.equal((await jobs("create")).length, 3);
    await prisma.aiJob.create({
      data: {
        userId: (await prisma.user.findUnique({ where: { telegramId: "940007" } })).id,
        kind: "router",
        status: "failed",
        costUsd: 60,
        finishedAt: new Date(),
      },
    });
    assert.match(
      await svc.handleRequest(req(940007, "referat tuzib ber suv haqida")),
      /vaqtincha to'xtatilgan/,
    );
  },
);

test(
  "personal dose question: redirected BEFORE any job, model or quota (3 scripts)",
  { skip },
  async () => {
    await fresh();
    const r = await svc.handleRequest(
      req(940008, "Paracetamol necha mg ichsam bo'ladi? tushuntiring"),
    );
    assert.match(r, /shifokor/);
    assert.equal((await jobs()).filter((j) => j.kind === "explain").length, 0);
    const ru = await svc.handleRequest(req(940009, "Объясни сколько мг ибупрофена мне пить"));
    assert.match(ru, /врач/);
    assert.equal((await jobs()).filter((j) => j.kind === "explain").length, 0);
  },
);

// ───────────── explain job ─────────────

test(
  "explain job: reply sent as rich text, quotes capped at 15 words, cost + fact marks recorded, no Batafsil",
  { skip },
  async () => {
    await fresh();
    const long = Array.from({ length: 25 }, (_, i) => `w${i}`).join(" ");
    svc.runExplain = async (text) => ({
      status: "ok",
      message: `Javob. «${long}» tamom.\n\nTekshirib ko'ring: 1928`,
      risk: "medium",
      domain: "medical",
      verified: true,
      claims: ["1928"],
      cost_usd: 0.07,
    });
    await svc.handleRequest(req(940010, "Antibiotik qanday ishlaydi? tushuntir"));
    await work();
    const r = sent.find((s) => s.t === "rich");
    assert.ok(r, "rich reply");
    assert.ok(r.md.includes("w14…»") && !r.md.includes("w15"), "quote trimmed to 15 words");
    assert.match(r.md, /Tekshirib ko'ring/);
    const j = (await jobs("explain"))[0];
    assert.equal(j.status, "done");
    assert.equal(j.costUsd, 0.07);
    const m = JSON.parse(j.meta);
    assert.deepEqual([m.risk, m.verified, m.claims, m.quotesTrimmed], ["medium", true, 1, 1]);
  },
);

test(
  "explain job: model redirect / need_input -> note sent, attempt refunded, cost stays in budget; error -> apology, no internal details",
  { skip },
  async () => {
    await fresh();
    svc.runExplain = async () => ({
      status: "redirect",
      message: "Mutaxassisga murojaat qiling.",
      reason: "unsafe",
      cost_usd: 0.09,
    });
    await svc.handleRequest(req(940011, "Nega bu dori ishlamaydi? tushuntir"));
    await work();
    assert.equal(sent.at(-1).txt, "Mutaxassisga murojaat qiling.");
    let j = (await jobs("explain"))[0];
    assert.deepEqual([j.status, j.costUsd], ["failed", 0.09]);
    await fresh();
    svc.runExplain = async () => ({
      status: "error",
      error: "claude rc=1 /home/secret/path",
      cost_usd: 0.01,
    });
    await svc.handleRequest(req(940012, "Fotosintez nima? tushuntir"));
    await work();
    assert.ok(!sent.some((s) => /secret|rc=1/.test(s.txt ?? "")), "internal error not leaked");
    assert.match(sent.at(-1).txt, /bu safar javob chiqmadi/);
    j = (await jobs("explain"))[0];
    assert.equal(j.status, "failed");
  },
);

test(
  "explain job NEGATIVE: a dose question that slipped past routing is redirected at run time, runExplain never called",
  { skip },
  async () => {
    await fresh();
    let called = 0;
    svc.runExplain = async () => {
      called++;
      return { status: "ok", message: "x" };
    };
    const u = await prisma.user.create({ data: { telegramId: "940013", fullName: "D" } });
    const job = await prisma.aiJob.create({
      data: {
        userId: u.id,
        kind: "explain",
        meta: JSON.stringify({
          chatId: 940013,
          messageId: 1,
          caption: "Bolamga necha mg paracetamol beray",
          intent: "explain",
          lang: "uz_latn",
        }),
      },
    });
    await svc.process({ id: job.id, meta: JSON.parse(job.meta) });
    assert.equal(called, 0);
    assert.match(sent.at(-1).txt, /shifokor/);
    assert.equal((await prisma.aiJob.findUnique({ where: { id: job.id } })).status, "failed");
  },
);

// ───────────── create job ─────────────

const makeDoc = (outDir, name = "referat.docx") => {
  mkdirSync(outDir, { recursive: true });
  const p = join(outDir, name);
  writeFileSync(p, "PK-fake");
  return p;
};

test(
  "create job: referat DOCX sent via sendDocument, file stays under AI_STORAGE_DIR/docs, create_cost reported, pages passed",
  { skip },
  async () => {
    await fresh();
    let seen;
    svc.runCreate = async (text, o) => {
      seen = o;
      return {
        status: "ok",
        kind: "referat",
        restricted: false,
        files: [makeDoc(o.outDir)],
        pages: 8,
        title: "Fotosintez",
        create_cost: 0.21,
        cost_usd: 0.21,
      };
    };
    await svc.handleRequest(req(940020, "Fotosintez haqida referat tuzib ber, 8 bet"));
    const queued = await svc.claim();
    await svc.process(queued);
    assert.equal(seen.pages, 8);
    assert.ok(seen.outDir.startsWith(join(svc.dir, "docs")), "document dir under AI_STORAGE_DIR");
    assert.equal(docs.length, 1);
    assert.match(docs[0].caption, /Fotosintez/);
    assert.ok(existsSync(docs[0].path), "document stays on disk after sending");
    const j = (await jobs("create"))[0];
    assert.deepEqual([j.status, j.costUsd], ["done", 0.21]);
    assert.equal(JSON.parse(j.meta).create_cost, 0.21);
  },
);

test(
  "create job: page request above 20 is capped at 20 before the pipeline sees it",
  { skip },
  async () => {
    await fresh();
    let pages;
    svc.runCreate = async (t, o) => {
      pages = o.pages;
      return { status: "need_input", message: "Mavzuni yozing", cost_usd: 0 };
    };
    await svc.handleRequest(req(940021, "Suv haqida referat tuzib ber, 100 bet"));
    await work();
    assert.equal(pages, 20);
  },
);

test(
  "create job: thesis request returns a marked study draft -> sent with the 'o'quv qoralama' note as caption",
  { skip },
  async () => {
    await fresh();
    svc.runCreate = async (t, o) => ({
      status: "ok",
      kind: "diplom",
      restricted: true,
      files: [makeDoc(o.outDir, "diplom.docx")],
      pages: 3.5,
      title: "Reja",
      message: "Faqat o'quv qoralama tayyorladim.",
      create_cost: 0.12,
    });
    await svc.handleRequest(req(940022, "diplom ishi tuzib ber, 60 bet"));
    await work();
    assert.equal(docs.length, 1);
    assert.match(docs[0].caption, /o'quv qoralama/);
  },
);

test(
  "create job NEGATIVE: non-draft diploma / kurs ishi / maqola file is NEVER sent; files removed, attempt refunded, cost kept",
  { skip },
  async () => {
    for (const [text, kind] of [
      ["diplom ishi tuzib ber, 60 bet", "diplom"],
      ["kurs ishi tuzib ber", "kurs_ishi"],
      ["ilmiy maqola tuzib ber", "maqola"],
      ["diplom ishi tuzib ber", "referat"],
    ]) {
      await fresh();
      let written;
      svc.runCreate = async (t, o) => {
        written = makeDoc(o.outDir, "finished.docx");
        return {
          status: "ok",
          kind,
          restricted: false,
          files: [written],
          pages: 40,
          title: "Tayyor ish",
          create_cost: 0.3,
        };
      };
      await svc.handleRequest(req(940023, text));
      await work();
      assert.equal(docs.length, 0, `${text}: no document sent`);
      assert.equal(existsSync(written), false, "the produced file is deleted");
      const j = (await jobs("create"))[0];
      assert.deepEqual(
        [j.status, j.error, j.costUsd],
        ["failed", "create_refused:not_draft", 0.3],
        text,
      );
      assert.match(sent.at(-1).txt, /o'quv qoralama/);
    }
  },
);

test(
  "create job NEGATIVE: >20 pages, path outside the job dir, and a failed upload never complete the job; upload failure refunds",
  { skip },
  async () => {
    await fresh();
    svc.runCreate = async (t, o) => ({
      status: "ok",
      kind: "referat",
      restricted: false,
      files: [makeDoc(o.outDir)],
      pages: 30,
      create_cost: 0.1,
    });
    await svc.handleRequest(req(940024, "suv haqida referat tuzib ber"));
    await work();
    assert.equal(docs.length, 0);
    assert.equal((await jobs("create"))[0].error, "create_refused:too_long");
    await fresh();
    const elsewhere = join(dir, "evil.docx");
    writeFileSync(elsewhere, "x");
    svc.runCreate = async () => ({
      status: "ok",
      kind: "referat",
      restricted: false,
      files: [elsewhere],
      pages: 3,
      create_cost: 0.1,
    });
    await svc.handleRequest(req(940025, "suv haqida referat tuzib ber"));
    await work();
    assert.equal(docs.length, 0);
    assert.equal((await jobs("create"))[0].error, "create_refused:path_outside");
    await fresh();
    svc.runCreate = async (t, o) => ({
      status: "ok",
      kind: "referat",
      restricted: false,
      files: [makeDoc(o.outDir)],
      pages: 3,
      create_cost: 0.1,
    });
    svc.sendDocument = async () => {
      throw new Error("sendDocument_failed:Bad Request");
    };
    await svc.handleRequest(req(940026, "suv haqida referat tuzib ber"));
    await work();
    const j = (await jobs("create"))[0];
    assert.deepEqual([j.status, j.error, j.costUsd], ["failed", "send_failed", 0.1]);
    assert.match(sent.at(-1).txt, /bu safar javob chiqmadi/);
  },
);

test(
  "create job: pipeline error -> apology + refund; thrown exception -> job failed, no crash",
  { skip },
  async () => {
    await fresh();
    svc.runCreate = async () => ({
      status: "error",
      error: "model returned no sections",
      create_cost: 0.05,
    });
    await svc.handleRequest(req(940027, "suv haqida referat tuzib ber"));
    await work();
    assert.equal((await jobs("create"))[0].status, "failed");
    await fresh();
    svc.runCreate = async () => {
      throw new Error("boom");
    };
    await svc.handleRequest(req(940028, "suv haqida referat tuzib ber"));
    await work();
    const j = (await jobs("create"))[0];
    assert.deepEqual([j.status, j.error], ["failed", "boom"]);
    assert.match(sent.at(-1).txt, /Bepul urinishingiz qaytarildi/);
  },
);

test(
  "service.cleanDocs: hourly throttle and TTL removal under AI_STORAGE_DIR/docs",
  { skip },
  async () => {
    const s2 = new AiSolveService(prisma, queue);
    const d = join(s2.dir, "docs", "jobX");
    mkdirSync(d, { recursive: true });
    const f = join(d, "a.docx");
    writeFileSync(f, "x");
    const now = Date.now();
    utimesSync(f, new Date(now - 30 * 86_400_000), new Date(now - 30 * 86_400_000));
    assert.equal(s2.cleanDocs(now), 1);
    assert.equal(existsSync(f), false);
    assert.equal(s2.cleanDocs(now + 1000), 0, "throttled within the hour");
  },
);
