#!/usr/bin/env node
// [workstream F] Admin tool for solution feedback (no UI):
//   node scripts/ai-recheck.mjs quality [--days 7]            -> 👍 share, top reasons, re-check counts
//   node scripts/ai-recheck.mjs list                           -> pending re-check requests
//   node scripts/ai-recheck.mjs run [--limit 5] [--dry-run] [--retry-failed]
//                                                              -> executes the Opus re-checks filed by 👎 "Noto'g'ri javob"
// Common: --db <file> (default prisma/oliymat.db). Needs `pnpm build` (reads dist/ai/*.js).
// A re-check = aisolver.recheck (the pipeline's independent verify stage, Opus). Its cost is ADDED to the original job
// (cost_usd + meta.recheckCost) so it lands in the monthly budget under the existing job kind; no new AiKind.
// The provider credential is read from the server-side env file by the child process env only; it is never printed.
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { resolve, dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const STALE_RUNNING_MS = 15 * 60_000;
const TZ_MS = 5 * 3_600_000; // Tashkent

const parseEnv = (text) => {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
};

async function dist(name) {
  return import(pathToFileURL(join(here, "..", "dist", "ai", name)).href);
}

/** Default executor: python -m aisolver.recheck with the provider env. Returns the parsed JSON result. */
async function pythonExec({ statement, solution, provider }) {
  const { buildProviderEnv, maskSecrets, normalizeProvider } = await dist("ai-provider.js");
  const envFile =
    process.env.AI_ENV_FILE || join(homedir(), ".config", "oliymat-ai", "claude-token.env");
  const secrets = existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {};
  const pe = buildProviderEnv(normalizeProvider(provider), secrets);
  if (!pe.ok) return { status: "error", error: pe.error, cost_usd: 0 };
  const dir = mkdtempSync(join(tmpdir(), "recheck-"));
  try {
    const sf = join(dir, "s.txt");
    const mf = join(dir, "m.md");
    const out = join(dir, "r.json");
    writeFileSync(sf, statement, { mode: 0o600 });
    writeFileSync(mf, solution, { mode: 0o600 });
    const tuning = Object.fromEntries(
      Object.entries(process.env).filter(
        ([k, v]) => k.startsWith("AISOLVER_") && typeof v === "string",
      ),
    );
    const env = {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? homedir(),
      PYTHONIOENCODING: "utf-8",
      ...tuning,
      ...pe.env,
    };
    const workerDir = process.env.AI_WORKER_DIR || resolve(here, "../../ai-worker");
    return await new Promise((res) => {
      const child = spawn(
        process.env.AI_PYTHON || "python3",
        ["-m", "aisolver.recheck", "--statement-file", sf, "--solution-file", mf, "--out", out],
        { cwd: workerDir, env },
      );
      let stderr = "";
      child.stderr.on("data", (d) => (stderr = (stderr + d).slice(-400)));
      const timer = setTimeout(() => child.kill("SIGKILL"), 5 * 60_000);
      child.on(
        "error",
        (e) => (
          clearTimeout(timer),
          res({ status: "error", error: maskSecrets(e.message, secrets), cost_usd: 0 })
        ),
      );
      child.on("close", (code) => {
        clearTimeout(timer);
        try {
          res(JSON.parse(readFileSync(out, "utf8")));
        } catch {
          res({
            status: "error",
            error: maskSecrets(`recheck rc=${code} ${stderr}`, secrets).slice(0, 300),
            cost_usd: 0,
          });
        }
      });
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function flag(args, name, def) {
  const i = args.indexOf(name);
  if (i < 0) return def;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
}
function bool(args, name) {
  const i = args.indexOf(name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
}

/** opts: { now?: ms, exec?: ({statement, solution, provider}) => Promise<result> } (tests inject both). */
export async function run(argv, dbPath, opts = {}) {
  const args = [...argv];
  const cmd = args.shift();
  const now = opts.now ?? Date.now();
  const db = new DatabaseSync(dbPath);
  try {
    if (cmd === "quality") {
      const days = Math.max(1, Math.min(90, Number(flag(args, "--days", 7)) || 7));
      const { summarizeFeedback } = await dist("ai-feedback.js");
      const rows = db
        .prepare(
          "SELECT rating, reason, created_at AS createdAt FROM ai_feedback WHERE created_at >= ?",
        )
        .all(now - days * 86_400_000);
      const recheck = Object.fromEntries(
        db
          .prepare(
            "SELECT recheck_status s, COUNT(*) n FROM ai_feedback WHERE recheck_status IS NOT NULL GROUP BY recheck_status",
          )
          .all()
          .map((r) => [r.s, r.n]),
      );
      return {
        ...summarizeFeedback(
          rows.map((r) => ({ ...r, createdAt: Number(r.createdAt) })),
          now,
          days,
        ),
        recheck,
      };
    }
    if (cmd === "list") {
      const rows = db
        .prepare(
          "SELECT id, job_id AS jobId, reason, recheck_status AS status, created_at AS createdAt FROM ai_feedback WHERE recheck_status IS NOT NULL ORDER BY created_at DESC LIMIT 50",
        )
        .all();
      return {
        pending: rows.filter((r) => r.status === "requested" || r.status === "running").length,
        rows,
      };
    }
    if (cmd !== "run")
      throw new Error(
        "buyruq: quality [--days N] | list | run [--limit N] [--dry-run] [--retry-failed]",
      );
    const limit = Math.max(1, Math.min(50, Number(flag(args, "--limit", 5)) || 5));
    const dry = bool(args, "--dry-run");
    const retry = bool(args, "--retry-failed");
    const statuses = retry ? "('requested','failed')" : "('requested')";
    const todo = db
      .prepare(
        `SELECT f.id id, f.job_id jobId, j.meta meta FROM ai_feedback f JOIN ai_jobs j ON j.id = f.job_id
         WHERE f.recheck_status IN ${statuses} OR (f.recheck_status = 'running' AND f.recheck_at < ?)
         ORDER BY f.created_at LIMIT ?`,
      )
      .all(now - STALE_RUNNING_MS, limit);
    if (dry) return { dryRun: true, wouldRun: todo.map((t) => t.jobId) };
    // monthly budget guard (same month rule as ai-config.mjs)
    const cfg = db
      .prepare("SELECT monthly_budget_usd b, provider p FROM ai_config WHERE id='singleton'")
      .get() ?? { b: 50, p: "subscription" };
    const local = new Date(now + TZ_MS);
    const monthStart = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - TZ_MS;
    const spent = Number(
      db
        .prepare("SELECT COALESCE(SUM(cost_usd),0) s FROM ai_jobs WHERE created_at >= ?")
        .get(monthStart).s,
    );
    if (spent >= cfg.b) return { ran: 0, skipped: "budget", spentUsd: spent };
    const exec = opts.exec ?? pythonExec;
    const results = [];
    for (const t of todo) {
      const claim = db
        .prepare(
          "UPDATE ai_feedback SET recheck_status='running', recheck_at=?, updated_at=? WHERE id=? AND (recheck_status IN ('requested','failed') OR (recheck_status='running' AND recheck_at < ?))",
        )
        .run(now, now, t.id, now - STALE_RUNNING_MS);
      if (Number(claim.changes) !== 1) continue; // another runner took it
      let meta = {};
      try {
        meta = t.meta ? JSON.parse(t.meta) : {};
      } catch {}
      let res;
      if (!meta.statement || !meta.solution)
        res = { status: "error", error: "no_stored_solution", cost_usd: 0 };
      else
        res = await exec({
          statement: String(meta.statement),
          solution: String(meta.solution),
          provider: cfg.p,
        }).catch((e) => ({
          status: "error",
          error: String(e?.message ?? e).slice(0, 200),
          cost_usd: 0,
        }));
      const cost = Math.max(0, Number(res.cost_usd) || 0);
      const ok = res.status === "ok";
      db.prepare(
        "UPDATE ai_feedback SET recheck_status=?, recheck_verdict=?, recheck_note=?, recheck_cost_usd=recheck_cost_usd+?, recheck_at=?, updated_at=? WHERE id=?",
      ).run(
        ok ? "done" : "failed",
        ok ? String(res.verdict ?? "") : null,
        String(ok ? (res.issues ?? "") : (res.error ?? "")).slice(0, 500),
        cost,
        now,
        now,
        t.id,
      );
      meta.recheckCost = Number(meta.recheckCost ?? 0) + cost;
      meta.recheckVerdict = ok ? res.verdict : "error";
      db.prepare("UPDATE ai_jobs SET cost_usd = cost_usd + ?, meta = ? WHERE id = ?").run(
        cost,
        JSON.stringify(meta),
        t.jobId,
      );
      results.push({
        jobId: t.jobId,
        status: ok ? "done" : "failed",
        verdict: ok ? res.verdict : null,
        costUsd: cost,
      });
    }
    return { ran: results.length, results };
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const di = args.indexOf("--db");
  const db = di >= 0 ? args.splice(di, 2)[1] : resolve(here, "../prisma/oliymat.db");
  try {
    console.log(JSON.stringify(await run(args, db), null, 2));
  } catch (e) {
    console.error(String(e?.message ?? e));
    process.exit(1);
  }
}
