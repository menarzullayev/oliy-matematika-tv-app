#!/usr/bin/env node
// AI sozlamalari (admin paneli tayyor bo'lguncha): node scripts/ai-config.mjs show|enable|disable|set <kalit> <qiymat> [--db fayl]
import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const KEYS = {
  dailyFreeLimit: { col: "daily_free_limit", int: true, min: 0, max: 1000 },
  monthlyBudgetUsd: { col: "monthly_budget_usd", min: 0, max: 100000 },
  estCostUsd: { col: "est_cost_usd", min: 0.01, max: 100 },
};

const PROVIDER_KEY = { subscription: "CLAUDE_CODE_OAUTH_TOKEN", api: "ANTHROPIC_API_KEY" };

/** Is the provider's credential NAME present in the server-side env file? (the value is never output) */
function keyPresent(provider, envFile) {
  if (!existsSync(envFile)) return false;
  return new RegExp(`^\\s*${PROVIDER_KEY[provider]}\\s*=\\s*\\S`, "m").test(
    readFileSync(envFile, "utf8"),
  );
}

export function run(argv, dbPath, opts = {}) {
  const cmd = argv[0];
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(
      `INSERT OR IGNORE INTO ai_config (id, updated_at) VALUES ('singleton', CURRENT_TIMESTAMP)`,
    );
    if (cmd === "enable" || cmd === "disable") {
      db.prepare(
        "UPDATE ai_config SET enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'singleton'",
      ).run(cmd === "enable" ? 1 : 0);
    } else if (cmd === "set" && argv[1] === "provider") {
      const p = argv[2];
      if (!Object.hasOwn(PROVIDER_KEY, p))
        throw new Error(`yaroqsiz provider: ${p} (subscription | api)`);
      const envFile =
        opts.envFile ||
        process.env.AI_ENV_FILE ||
        join(homedir(), ".config", "oliymat-ai", "claude-token.env");
      if (!keyPresent(p, envFile))
        throw new Error(`serverda ${PROVIDER_KEY[p]} topilmadi: provider o'zgartirilmadi`);
      db.prepare(
        "UPDATE ai_config SET provider = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'singleton'",
      ).run(p);
    } else if (cmd === "set") {
      const spec = KEYS[argv[1]];
      const v = Number(argv[2]);
      if (!spec) throw new Error(`noma'lum kalit: ${argv[1]} (${Object.keys(KEYS).join(", ")})`);
      if (!Number.isFinite(v) || v < spec.min || v > spec.max || (spec.int && !Number.isInteger(v)))
        throw new Error(`yaroqsiz qiymat: ${argv[2]}`);
      db.prepare(
        `UPDATE ai_config SET ${spec.col} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'singleton'`,
      ).run(v);
    } else if (cmd !== "show") {
      throw new Error(
        "buyruq: show | enable | disable | set <kalit> <qiymat> | set provider <subscription|api>",
      );
    }
    const r = db
      .prepare(
        "SELECT enabled, daily_free_limit, monthly_budget_usd, est_cost_usd, budget_alert_month, provider FROM ai_config WHERE id='singleton'",
      )
      .get();
    // Prisma SQLite'da DateTime millisekund (butun son) sifatida saqlanadi; oy Toshkent vaqti (UTC+5) bo'yicha
    const local = new Date(Date.now() + 5 * 3_600_000);
    const monthStartMs = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - 5 * 3_600_000;
    const spent = db
      .prepare("SELECT COALESCE(SUM(cost_usd),0) s, COUNT(*) n FROM ai_jobs WHERE created_at >= ?")
      .get(monthStartMs);
    return {
      enabled: !!r.enabled,
      dailyFreeLimit: r.daily_free_limit,
      monthlyBudgetUsd: r.monthly_budget_usd,
      estCostUsd: r.est_cost_usd,
      budgetAlertMonth: r.budget_alert_month,
      provider: r.provider,
      monthSpentUsd: Number(spent.s.toFixed(4)),
      monthJobs: spent.n,
    };
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const di = args.indexOf("--db");
  const db =
    di >= 0
      ? args.splice(di, 2)[1]
      : resolve(dirname(fileURLToPath(import.meta.url)), "../prisma/oliymat.db");
  try {
    console.log(JSON.stringify(run(args, db)));
  } catch (e) {
    console.error("xato:", e.message);
    process.exitCode = 1;
  }
}
