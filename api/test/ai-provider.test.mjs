/** AI provider switch: pure helpers, admin service/controller guards, spawn env and secret handling (no network). */
import { test, beforeAll, afterAll } from "vitest";
import assert from "node:assert";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Reflector } from "@nestjs/core";
import { PrismaClient } from "@prisma/client";
import { prismaOptions } from "../prisma/client-options.cjs";
import {
  buildProviderEnv,
  isProvider,
  maskSecrets,
  normalizeProvider,
  ProviderHealth,
} from "../dist/ai/infrastructure/provider.js";
import { AiConfigController, AiConfigService } from "../dist/ai/ai-config.service.js";
import { AiQueueService } from "../dist/ai/ai-queue.service.js";
import { AiSolveService } from "../dist/ai/ai-solve.service.js";
import { RolesGuard } from "../dist/auth/presentation/roles.guard.js";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
const OAUTH = "oauth-SECRET-TOKEN-1111";
const APIKEY = "sk-ant-SECRET-KEY-2222";

test("isProvider / normalizeProvider: faqat subscription|api; noma'lum qiymat -> subscription", () => {
  assert.ok(isProvider("subscription") && isProvider("api"));
  for (const bad of ["API", "bedrock", "", null, undefined, 1, {}])
    assert.equal(isProvider(bad), false, String(bad));
  assert.equal(normalizeProvider("zzz"), "subscription");
  assert.equal(normalizeProvider("api"), "api");
});

test("buildProviderEnv: faqat tanlangan provayder kaliti o'tadi; boshqasi tashlanadi; kalit yo'q -> xato (zaxira YO'Q)", () => {
  const secrets = {
    CLAUDE_CODE_OAUTH_TOKEN: OAUTH,
    ANTHROPIC_API_KEY: APIKEY,
    ANTHROPIC_AUTH_TOKEN: "x".repeat(12),
    HTTPS_PROXY: "http://p:1",
  };
  const sub = buildProviderEnv("subscription", secrets);
  assert.ok(sub.ok);
  assert.equal(sub.env.CLAUDE_CODE_OAUTH_TOKEN, OAUTH);
  assert.equal(sub.env.ANTHROPIC_API_KEY, undefined);
  assert.equal(sub.env.ANTHROPIC_AUTH_TOKEN, undefined);
  assert.equal(sub.env.HTTPS_PROXY, "http://p:1", "kalit bo'lmagan sozlamalar saqlanadi");
  assert.equal(sub.env.AISOLVER_PROVIDER, "subscription");
  const api = buildProviderEnv("api", secrets);
  assert.ok(api.ok);
  assert.equal(api.env.ANTHROPIC_API_KEY, APIKEY);
  assert.equal(api.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  assert.equal(api.env.AISOLVER_PROVIDER, "api");
  // api tanlangan, faqat obuna tokeni bor -> avtomatik o'tmaydi
  const miss = buildProviderEnv("api", { CLAUDE_CODE_OAUTH_TOKEN: OAUTH });
  assert.deepEqual(miss, { ok: false, error: "provider_key_missing:api" });
  assert.equal(buildProviderEnv("subscription", { ANTHROPIC_API_KEY: APIKEY }).ok, false);
});

test("maskSecrets: qiymatlar *** bilan almashadi", () => {
  const t = maskSecrets(`boom ${OAUTH} and ${APIKEY}`, { A: OAUTH, B: APIKEY });
  assert.ok(!t.includes("SECRET"));
  assert.match(t, /\*\*\*/);
});

test("ProviderHealth: 3 ketma-ket xatoda BIR marta signal; muvaffaqiyat nolga qaytaradi; providerlar alohida", () => {
  const h = new ProviderHealth();
  assert.deepEqual(
    [
      h.record("api", false),
      h.record("api", false),
      h.record("api", false),
      h.record("api", false),
    ],
    [false, false, true, false],
  );
  assert.equal(h.record("subscription", false), false, "boshqa provayder alohida hisoblanadi");
  h.record("api", true);
  assert.equal(h.streak("api"), 0);
  h.record("api", false);
  h.record("api", false);
  assert.equal(h.record("api", false), true, "yangi seriya yana signal beradi");
});

test("RolesGuard: oddiy foydalanuvchi provayderni almashtira OLMAYDI; admin/superadmin mumkin", () => {
  const guard = new RolesGuard(new Reflector());
  const ctx = (role) => ({
    getHandler: () => AiConfigController.prototype.set,
    getClass: () => AiConfigController,
    switchToHttp: () => ({ getRequest: () => ({ user: role ? { role } : undefined }) }),
  });
  for (const role of ["student", "teacher", undefined])
    assert.throws(() => guard.canActivate(ctx(role)), /Ruxsat yo'q/, String(role));
  assert.equal(guard.canActivate(ctx("admin")), true);
  assert.equal(guard.canActivate(ctx("superadmin")), true);
  const getCtx = { ...ctx("student"), getHandler: () => AiConfigController.prototype.get };
  assert.throws(() => guard.canActivate(getCtx), /Ruxsat yo'q/, "o'qish ham faqat admin");
});

let dir, prisma, queue, cfgSvc, svc;
beforeAll(async () => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "aiprov-"));
  const db = join(dir, "t.db");
  copyFileSync(SEED_DB, db);
  const raw = new DatabaseSync(db);
  ensureAiSchema(raw);
  raw.close();
  prisma = new PrismaClient(prismaOptions("file:" + db.replace(/\\/g, "/")));
  queue = new AiQueueService(prisma);
  process.env.AI_STORAGE_DIR = join(dir, "ai");
  cfgSvc = new AiConfigService(prisma);
  svc = new AiSolveService(prisma, queue);
});
afterAll(async () => {
  await prisma?.$disconnect();
  if (dir) rmSync(dir, { recursive: true, force: true });
  delete process.env.AI_ENV_FILE;
});

const envFile = (content) => {
  const f = join(dir, `env-${Math.random().toString(36).slice(2)}`);
  writeFileSync(f, content);
  process.env.AI_ENV_FILE = f;
};

test(
  "AiConfigService.setProvider: yaroqsiz qiymat 400; kalit yo'q 409 (o'zgarmaydi); kalit bor -> saqlanadi; standart subscription",
  { skip },
  async () => {
    await prisma.aiConfig.deleteMany({});
    envFile(`CLAUDE_CODE_OAUTH_TOKEN=${OAUTH}\n`);
    assert.equal((await cfgSvc.get()).provider, "subscription");
    for (const bad of ["bedrock", "", undefined, null, 5, "API"])
      await assert.rejects(cfgSvc.setProvider(bad), /provider must be one of/, String(bad));
    await assert.rejects(cfgSvc.setProvider("api"), /provider_key_missing:api/);
    assert.equal((await cfgSvc.get()).provider, "subscription", "kalit yo'q: o'zgarmadi");
    envFile(`CLAUDE_CODE_OAUTH_TOKEN=${OAUTH}\nANTHROPIC_API_KEY=${APIKEY}\n`);
    const r = await cfgSvc.setProvider("api");
    assert.equal(r.provider, "api");
    assert.deepEqual(r.keysPresent, { subscription: true, api: true });
    assert.ok(!JSON.stringify(r).includes("SECRET"), "javobda kalit qiymati yo'q");
    assert.equal((await queue.config()).provider, "api");
  },
);

test(
  "execPython: tanlangan provayder kaliti yo'q -> spawn QILINMAYDI, xato kalit nomi bilan (qiymatsiz); 3 ketma-ket -> adminlarga signal, avtomatik almashmaydi",
  { skip },
  async () => {
    await prisma.aiConfig.deleteMany({});
    await prisma.aiConfig.create({ data: { enabled: true, provider: "api" } });
    envFile(`CLAUDE_CODE_OAUTH_TOKEN=${OAUTH}\n`); // api kaliti yo'q
    const alerts = [];
    queue.alertAdmins = async (t) => alerts.push(t);
    process.env.AI_PYTHON = "this-binary-must-not-be-spawned";
    try {
      const rs = [];
      for (let i = 0; i < 4; i++) rs.push(await svc.runScan("/nonexistent.jpg"));
      for (const r of rs) {
        assert.equal(r.status, "error");
        assert.equal(r.error, "provider_key_missing:api");
        assert.equal(r.provider, "api");
      }
      assert.equal(alerts.length, 1, "signal seriyada bir marta (3-xatoda)");
      assert.match(alerts[0], /"api" ketma-ket 3 marta/);
      assert.ok(!alerts[0].includes("SECRET") && !alerts[0].includes(OAUTH));
      assert.equal((await queue.config()).provider, "api", "AVTOMATIK almashtirilmadi");
    } finally {
      delete process.env.AI_PYTHON;
      delete queue.alertAdmins;
    }
  },
);

test(
  "execPython: jarayon muhitida faqat tanlangan kalit; xato matnida kalit MASKALANADI; muvaffaqiyatda provider yoziladi va seriya nolga qaytadi",
  { skip },
  async () => {
    await prisma.aiConfig.deleteMany({});
    await prisma.aiConfig.create({ data: { enabled: true, provider: "subscription" } });
    envFile(`CLAUDE_CODE_OAUTH_TOKEN=${OAUTH}
ANTHROPIC_API_KEY=${APIKEY}
`);
    // a fake "python": node running this script with the same argv shape (script, --out file)
    const leak = join(dir, "leak.mjs");
    writeFileSync(
      leak,
      `console.error("token=" + process.env.CLAUDE_CODE_OAUTH_TOKEN + " key=" + process.env.ANTHROPIC_API_KEY + " prov=" + process.env.AISOLVER_PROVIDER); process.exit(3);`,
    );
    const okScript = join(dir, "ok.mjs");
    writeFileSync(
      okScript,
      `import { writeFileSync } from "node:fs"; const out = process.argv[process.argv.indexOf("--out") + 1]; writeFileSync(out, JSON.stringify({ status: "scan", problems: [], cost_usd: 0.01, key: String(process.env.ANTHROPIC_API_KEY) }));`,
    );
    mkdirSync(svc.dir, { recursive: true });
    process.env.AI_PYTHON = process.execPath;
    const alerts = [];
    queue.alertAdmins = async (t) => alerts.push(t);
    try {
      const bad = await svc.execPython([leak]);
      assert.equal(bad.status, "error");
      assert.match(bad.error, /token=\*\*\*/, "obuna tokeni maskalandi");
      assert.match(
        bad.error,
        /key=undefined/,
        "api kaliti subscription rejimida jarayonga BERILMAGAN",
      );
      assert.match(bad.error, /prov=subscription/);
      assert.ok(!bad.error.includes("SECRET"));
      assert.equal(svc.health.streak("subscription"), 1);
      const good = await svc.execPython([okScript]);
      assert.equal(good.status, "scan", JSON.stringify(good));
      assert.equal(good.provider, "subscription");
      assert.equal(good.key, "undefined", "api kaliti sizmadi");
      assert.equal(svc.health.streak("subscription"), 0, "muvaffaqiyat seriyani nolga qaytardi");
      assert.equal(alerts.length, 0);
    } finally {
      delete process.env.AI_PYTHON;
      delete queue.alertAdmins;
    }
  },
);
