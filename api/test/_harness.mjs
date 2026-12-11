/**
 * E2E harness — real Nest serverni ephemeral portda seed DB'ning VAQTINCHALIK
 * nusxasi bilan ko'taradi (prod DB'ga tegilmaydi). e2e.test.mjs va
 * integrity-e2e.test.mjs shu moduldan foydalanadi.
 *
 * Har test fayli alohida jarayonda ishlaydi (`node --test`), shuning uchun
 * port/DB nomi pid'dan olinadi; fayllar bir-biriga xalaqit bermasligi uchun
 * har biri boshqa `portBase` beradi.
 */
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { copyFileSync, existsSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));

export const apiDir = join(__dirname, "..");
export const SEED_DB = process.env.E2E_SEED_DB || join(apiDir, "prisma", "e2e-seed.db"); // built by global-setup.mjs
export const BOT_TOKEN = "e2e-test-bot-token-1234567890";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const jget = async (r) => ({ ok: r.ok, status: r.status, body: await r.json() });

/** Telegram initData'ni bot tokeni bilan imzolash (login uchun). */
export function craftInitData(user) {
  const p = new URLSearchParams();
  p.set("user", JSON.stringify(user));
  p.set("auth_date", String(Math.floor(Date.now() / 1000)));
  p.set("query_id", "AAE_E2E");
  const dcs = [...p.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  p.set("hash", createHmac("sha256", secret).update(dcs).digest("hex"));
  return p.toString();
}

/**
 * fetch with a per-request deadline. A stuck request fails with a named error (label, method, path) instead of
 * hanging until the test timeout. Used by login and the readiness probe; tests call it through `apiFetch`.
 */
export async function apiFetch(label, url, init = {}, ms = 15_000) {
  const method = init.method ?? "GET";
  const path = new URL(url).pathname;
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  } catch (e) {
    const timedOut = e?.name === "TimeoutError" || e?.name === "AbortError";
    throw new Error(
      `${label} ${method} ${path}: ${timedOut ? `no response in ${ms} ms` : (e?.message ?? e)}`,
      { cause: e },
    );
  }
}

/**
 * Serverni kutish. /health is probed only after OUR child logged `api_started` for this port: the child
 * logs it after its own listen() succeeded, so a foreign server already on the port cannot answer for it.
 * Returns false early when the child has already exited (e.g. EADDRINUSE).
 */
async function waitReady(port, child, ownStarted, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) return false;
    if (ownStarted()) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/health`, {
          signal: AbortSignal.timeout(3_000),
        });
        if (r.ok) return true;
      } catch {
        /* hali javob bermadi */
      }
    }
    await sleep(300);
  }
  return false;
}

/** Bind retries after the first attempt: the port freed by freePort() can be taken before the child binds it. */
const BIND_RETRIES = 3;

/** Seed DB va dist mavjudmi (yo'q bo'lsa test skip qilinadi). */
export function prerequisitesMissing() {
  // Not a skip: a missing seed or build means the run is broken (0008.97), so it throws.
  if (!existsSync(SEED_DB)) throw new Error("e2e seed DB yo'q (global-setup.mjs ishlamadi)");
  if (!existsSync(join(apiDir, "dist", "main.js")))
    throw new Error("dist/main.js yo'q — avval `nest build`");
  return null;
}

import { createServer } from "node:net";

/**
 * Ports that Node's fetch refuses with "bad port" (the Fetch standard's blocked-port list, as Node 24 enforces
 * it). 10080 is one of them: a harness on that port could never pass /health. Checked by harness-bad-port.test.mjs.
 */
export const FETCH_BAD_PORTS = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102,
  103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465,
  512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993,
  995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668,
  6669, 6679, 6697, 10080,
]);

/**
 * A free port on 127.0.0.1 that fetch accepts: the preferred one when free and not blocked, else an OS-assigned one.
 */
export async function freePort(preferred) {
  const tryListen = (p) =>
    new Promise((res) => {
      const srv = createServer();
      srv.once("error", () => res(null));
      srv.listen(p, "127.0.0.1", () => {
        const actual = srv.address().port;
        srv.close(() => res(actual));
      });
    });
  for (const p of [preferred, 0, 0, 0]) {
    const got = await tryListen(p);
    if (got !== null && !FETCH_BAD_PORTS.has(got)) return got;
  }
  throw new Error(`no free fetchable port on 127.0.0.1 (preferred ${preferred})`);
}

/**
 * Serverni ko'taradi. Qaytaradi: { BASE, prisma, stop() }.
 * `stop()` — serverni o'ldiradi va temp DB fayllarini tozalaydi (finally'da chaqiring).
 */
export async function startApi({ portBase = 8000, tag = "e2e" } = {}) {
  const dbFile = `${tag}-${process.pid}.db`;
  const tmpDb = join(apiDir, "prisma", dbFile);
  copyFileSync(SEED_DB, tmpDb);

  // First try: the fixed `portBase + pid % 900` (predictable). Retries: a port from the OS, only when the
  // child could not bind (EADDRINUSE); a failed readiness on a bound child is reported, not retried.
  let attempt = await launch(await freePort(portBase + (process.pid % 900)), tmpDb, dbFile);
  for (let i = 0; i < BIND_RETRIES && !attempt.api && attempt.bindConflict; i++) {
    attempt = await launch(await freePort(0), tmpDb, dbFile);
  }
  if (!attempt.api) {
    for (const f of [tmpDb, `${tmpDb}-journal`, `${tmpDb}-wal`, `${tmpDb}-shm`]) {
      if (existsSync(f)) rmSync(f, { force: true });
    }
    throw new Error(attempt.error);
  }
  return attempt.api;
}

async function launch(port, tmpDb, dbFile) {
  const proc = spawn(process.execPath, [join(apiDir, "dist", "main.js")], {
    cwd: apiDir,
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: `file:./${dbFile}`,
      // the seed wrote its material files here (global-setup.mjs), not to api/storage
      STORAGE_ROOT: join(apiDir, "prisma", "e2e-storage"),
      BOT_TOKEN,
      JWT_SECRET: "e2e-jwt-secret",
      JWT_ACCESS_TTL: "3600",
      JWT_REFRESH_TTL: "2592000",
      NODE_ENV: "test",
      // test-only: production defaults (5 payment POST/min, 60 req/min) stay unchanged unless overridden
      PAYMENT_THROTTLE_LIMIT: process.env.PAYMENT_THROTTLE_LIMIT ?? "1000",
      THROTTLE_LIMIT: process.env.THROTTLE_LIMIT ?? "1000",
      BOT_MODE: "polling",
      CORS_ORIGINS: "",
      ROOT_TELEGRAM_IDS: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  proc.stdout.on("data", (d) => (serverLog += d));
  proc.stderr.on("data", (d) => (serverLog += d));

  const killChild = async () => {
    // (3) the child is killed AND awaited (up to 5 s) before the next file may reuse its port or DB
    if (proc.exitCode === null && proc.signalCode === null) {
      const exited = new Promise((r) => proc.once("exit", r));
      proc.kill("SIGKILL");
      await Promise.race([exited, sleep(5_000)]);
    }
  };

  // Only a child whose own log says it bound `port` counts as the server under test.
  const ownStarted = () =>
    serverLog.split("\n").some((line) => {
      try {
        const j = JSON.parse(line);
        return j.msg === "api_started" && j.port === port;
      } catch {
        return false;
      }
    });

  const ready = await waitReady(port, proc, ownStarted);
  if (!ready) {
    const code = proc.exitCode ?? `signal ${proc.signalCode}`;
    const tail = serverLog.trimEnd().split("\n").slice(-20).join("\n");
    await killChild();
    return {
      error: `server ${port} not ready within 20 s (child exit: ${code}); last output:\n${tail}`,
      bindConflict: /EADDRINUSE/.test(serverLog),
    };
  }

  const { PrismaClient } = require("@prisma/client");
  const { prismaOptions } = require("../prisma/client-options.cjs");
  const prisma = new PrismaClient(prismaOptions(`file:${tmpDb}`));

  const api = {
    BASE: `http://127.0.0.1:${port}/api/v1`,
    prisma,
    serverLog: () => serverLog,
    stop: async () => {
      await prisma.$disconnect().catch(() => {});
      await killChild();
      for (const f of [tmpDb, `${tmpDb}-journal`, `${tmpDb}-wal`, `${tmpDb}-shm`]) {
        try {
          if (existsSync(f)) rmSync(f);
        } catch {
          /* tozalash best-effort */
        }
      }
    },
  };
  return { api };
}

/** Login → { access, refresh, H } (Authorization header tayyor). */
export async function login(BASE, user) {
  const res = await jget(
    await apiFetch("login", `${BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: craftInitData(user) }),
    }),
  );
  if (res.status !== 201) throw new Error(`login: ${JSON.stringify(res.body)}`);
  const { accessToken, refreshToken } = res.body.data;
  return {
    access: accessToken,
    refresh: refreshToken,
    H: { Authorization: `Bearer ${accessToken}` },
  };
}
