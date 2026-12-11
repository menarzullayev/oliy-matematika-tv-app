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

/** Serverni kutish — /health 200 qaytargunicha. Returns false early when the child has already exited. */
async function waitReady(port, child, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) return false;
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(3_000),
      });
      if (r.ok) return true;
    } catch {
      /* hali ko'tarilmadi (yoki javob bermadi) */
    }
    await sleep(300);
  }
  return false;
}

/** Seed DB va dist mavjudmi (yo'q bo'lsa test skip qilinadi). */
export function prerequisitesMissing() {
  // Not a skip: a missing seed or build means the run is broken (0008.97), so it throws.
  if (!existsSync(SEED_DB)) throw new Error("e2e seed DB yo'q (global-setup.mjs ishlamadi)");
  if (!existsSync(join(apiDir, "dist", "main.js")))
    throw new Error("dist/main.js yo'q — avval `nest build`");
  return null;
}

import { createServer, connect } from "node:net";
import { execFileSync } from "node:child_process";

/** Who listens on the port: pid and the raw line from netstat (Windows) or ss (Linux). */
export function portOwners(port) {
  const re = new RegExp(`:${port}\\s`);
  try {
    if (process.platform === "win32") {
      const out = execFileSync("netstat", ["-ano", "-p", "tcp"], {
        encoding: "utf8",
        timeout: 5_000,
      });
      return out
        .split("\n")
        .filter((l) => /LISTENING/.test(l) && re.test(l))
        .map((l) => ({
          line: l.trim().replace(/\s+/g, " "),
          pid: Number(l.trim().split(/\s+/).pop()),
        }));
    }
    const out = execFileSync("ss", ["-ltnp"], { encoding: "utf8", timeout: 5_000 });
    return out
      .split("\n")
      .filter((l) => re.test(l))
      .map((l) => ({
        line: l.trim().replace(/\s+/g, " "),
        pid: Number(l.match(/pid=(\d+)/)?.[1]) || null,
      }));
  } catch (e) {
    return [{ line: `owner lookup failed: ${e.code ?? e.message}`, pid: null }];
  }
}

/** A raw TCP connect to 127.0.0.1:port, 2 s deadline. */
export function tcpConnects(port) {
  return new Promise((resolve) => {
    const sock = connect({ port, host: "127.0.0.1" });
    const done = (ok) => {
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(2_000, () => done(false));
    sock.once("connect", () => done(true));
    sock.once("error", () => done(false));
  });
}

/** One line for a readiness failure: TCP result, every listener on the port, and whether the child is one. */
export async function readinessDiagnostics(port, childPid) {
  const owners = portOwners(port);
  const connected = await tcpConnects(port);
  const childListens = owners.some((o) => o.pid === childPid);
  const listed = owners.length
    ? owners.map((o) => `pid ${o.pid ?? "?"} [${o.line}]`).join(" | ")
    : "none found";
  return `diagnostics: tcp connect to 127.0.0.1:${port} ${connected ? "ok" : "failed"}; listeners: ${listed}; child pid ${childPid} ${childListens ? "IS a listener" : "is NOT a listener"}`;
}

/** True while a process with this pid exists (EPERM also means it exists). */
export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

async function freePort(preferred) {
  const tryListen = (p) =>
    new Promise((res) => {
      const srv = createServer();
      srv.once("error", () => res(null));
      srv.listen(p, "127.0.0.1", () => {
        const actual = srv.address().port;
        srv.close(() => res(actual));
      });
    });
  return (await tryListen(preferred)) ?? (await tryListen(0)) ?? preferred;
}

/**
 * Serverni ko'taradi. Qaytaradi: { BASE, prisma, stop() }.
 * `stop()` — serverni o'ldiradi va temp DB fayllarini tozalaydi (finally'da chaqiring).
 */
export async function startApi({ portBase = 8000, tag = "e2e" } = {}) {
  // Free port from the OS: fixed `portBase + pid % 900` collided between parallel test files (flaky).
  const port = await freePort(portBase + (process.pid % 900));
  const dbFile = `${tag}-${process.pid}.db`;
  const tmpDb = join(apiDir, "prisma", dbFile);
  copyFileSync(SEED_DB, tmpDb);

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

  const stop = async () => {
    // (3) the child is killed AND awaited (up to 5 s) before the next file may reuse its port or DB
    if (proc.exitCode === null && proc.signalCode === null) {
      const exited = new Promise((r) => proc.once("exit", r));
      proc.kill("SIGKILL");
      await Promise.race([exited, sleep(5_000)]);
    }
    // Diagnostics only: a child still listed after its kill, or a listener left on the port, is named in the log.
    const leftover = portOwners(port).filter((o) => o.pid !== null);
    if (isAlive(proc.pid) || leftover.length) {
      console.error(
        `[harness] after stop: child pid ${proc.pid} alive=${isAlive(proc.pid)}; port ${port} listeners: ${leftover.map((o) => o.pid).join(",") || "none"}`,
      );
    }
    for (const f of [tmpDb, `${tmpDb}-journal`, `${tmpDb}-wal`, `${tmpDb}-shm`]) {
      try {
        if (existsSync(f)) rmSync(f);
      } catch {
        /* tozalash best-effort */
      }
    }
  };

  const ready = await waitReady(port, proc);
  if (!ready) {
    const code = proc.exitCode ?? `signal ${proc.signalCode}`;
    const tail = serverLog.trimEnd().split("\n").slice(-20).join("\n");
    // Diagnostics before the stop: afterwards the child and its listener are gone.
    const diag = await readinessDiagnostics(port, proc.pid);
    await stop();
    throw new Error(
      `server ${port} not ready within 20 s (child exit: ${code}); ${diag}; last output:\n${tail}`,
    );
  }

  const { PrismaClient } = require("@prisma/client");
  const { prismaOptions } = require("../prisma/client-options.cjs");
  const prisma = new PrismaClient(prismaOptions(`file:${tmpDb}`));

  return {
    BASE: `http://127.0.0.1:${port}/api/v1`,
    prisma,
    serverLog: () => serverLog,
    stop: async () => {
      await prisma.$disconnect().catch(() => {});
      await stop();
    },
  };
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
