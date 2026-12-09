import { test } from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { checkProductionEnv, INSECURE_JWT_FALLBACK } from "../dist/common/env-guard.js";
import { apiDir } from "./_harness.mjs";

const GOOD = {
  NODE_ENV: "production",
  JWT_SECRET: "x".repeat(48),
  BOT_TOKEN: "1234567890:AAH" + "a".repeat(32),
  WEBAPP_URL: "https://math.example.uz",
  ROOT_TELEGRAM_IDS: "123456789",
  DATABASE_URL: "file:./x.db",
  CORS_ORIGINS: "https://math.example.uz",
};

test("production: to'g'ri sozlama — xatosiz", () => {
  const r = checkProductionEnv(GOOD);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

test("production bo'lmasa (test/dev) — tekshiruv o'tkazilmaydi", () => {
  assert.deepEqual(checkProductionEnv({ NODE_ENV: "test" }), { errors: [], warnings: [] });
  assert.deepEqual(checkProductionEnv({}), { errors: [], warnings: [] });
});

test("JWT_SECRET: yo'q / zaxira qiymat / qisqa — RAD", () => {
  for (const jwt of [undefined, "", INSECURE_JWT_FALLBACK, "short", "y".repeat(31)]) {
    const r = checkProductionEnv({ ...GOOD, JWT_SECRET: jwt });
    assert.ok(
      r.errors.some((e) => e.startsWith("JWT_SECRET")),
      `JWT=${String(jwt)}`,
    );
  }
  assert.deepEqual(checkProductionEnv({ ...GOOD, JWT_SECRET: "y".repeat(32) }).errors, []);
});

test("BOT_TOKEN / WEBAPP_URL / ROOT ids / DATABASE_URL / BOT_MODE qoidalari", () => {
  assert.ok(
    checkProductionEnv({ ...GOOD, BOT_TOKEN: undefined }).errors.some((e) =>
      e.startsWith("BOT_TOKEN"),
    ),
  );
  assert.ok(
    checkProductionEnv({ ...GOOD, BOT_TOKEN: "PASTE_TOKEN_HERE" }).errors.some((e) =>
      e.includes("formati"),
    ),
  );
  assert.ok(
    checkProductionEnv({ ...GOOD, WEBAPP_URL: "http://x.uz" }).errors.some((e) =>
      e.startsWith("WEBAPP_URL"),
    ),
  );
  assert.ok(
    checkProductionEnv({ ...GOOD, ROOT_TELEGRAM_IDS: "" }).errors.some((e) =>
      e.startsWith("ROOT_TELEGRAM_IDS"),
    ),
  );
  assert.ok(
    checkProductionEnv({ ...GOOD, ROOT_TELEGRAM_IDS: "PASTE_YOUR_NUMERIC_ID_HERE" }).errors.some(
      (e) => e.startsWith("ROOT_TELEGRAM_IDS"),
    ),
  );
  assert.ok(
    checkProductionEnv({ ...GOOD, DATABASE_URL: "" }).errors.some((e) =>
      e.startsWith("DATABASE_URL"),
    ),
  );
  assert.ok(
    checkProductionEnv({ ...GOOD, BOT_MODE: "magic" }).errors.some((e) => e.startsWith("BOT_MODE")),
  );
});

test("webhook rejimi: WEBHOOK_SECRET va PUBLIC_URL majburiy; mock solver production'da taqiq", () => {
  const w = checkProductionEnv({ ...GOOD, BOT_MODE: "webhook" });
  assert.ok(
    w.errors.some((e) => e.includes("WEBHOOK_SECRET")) &&
      w.errors.some((e) => e.includes("PUBLIC_URL")),
  );
  assert.deepEqual(
    checkProductionEnv({
      ...GOOD,
      BOT_MODE: "webhook",
      WEBHOOK_SECRET: "w".repeat(24),
      PUBLIC_URL: "https://x.uz",
    }).errors,
    [],
  );
  assert.ok(
    checkProductionEnv({ ...GOOD, SOLVER_PROVIDER: "mock" }).errors.some((e) =>
      e.startsWith("SOLVER_PROVIDER"),
    ),
  );
  assert.ok(
    checkProductionEnv({ ...GOOD, CORS_ORIGINS: "" }).warnings.some((e) =>
      e.startsWith("CORS_ORIGINS"),
    ),
  );
});

test("xabarlarda qiymat OSHKOR bo'lmaydi", () => {
  const secret = "SUPERSECRETVALUE_" + "z".repeat(40);
  const r = checkProductionEnv({
    ...GOOD,
    JWT_SECRET: "short",
    BOT_TOKEN: secret,
    ROOT_TELEGRAM_IDS: secret,
  });
  assert.ok(!JSON.stringify(r).includes("SUPERSECRETVALUE"), "qiymat xabarga chiqdi");
});

test("REAL ishga tushish: production + JWT_SECRET yo'q -> jarayon exit(1), port ochilmaydi", () => {
  const r = spawnSync(process.execPath, [join(apiDir, "dist", "main.js")], {
    cwd: apiDir,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      PORT: "0",
      DATABASE_URL: "file:./x.db",
      BOT_TOKEN: GOOD.BOT_TOKEN,
      WEBAPP_URL: GOOD.WEBAPP_URL,
      ROOT_TELEGRAM_IDS: GOOD.ROOT_TELEGRAM_IDS,
    },
    encoding: "utf-8",
    timeout: 30000,
  });
  assert.equal(r.status, 1, `exit=${r.status}\n${r.stdout}\n${r.stderr}`.slice(0, 400));
  assert.ok(/env_invalid/.test(r.stdout + r.stderr) && /JWT_SECRET/.test(r.stdout + r.stderr));
  assert.ok(!/api_started/.test(r.stdout + r.stderr), "server baribir ko'tarildi");
});
