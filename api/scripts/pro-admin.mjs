#!/usr/bin/env node
// [workstream P] Pro plan admin (manual support/testing tool). Direct SQLite access, no server needed.
//   node scripts/pro-admin.mjs list                               active Pro subscriptions (charge ids masked)
//   node scripts/pro-admin.mjs grant <telegramId> [days=30]       manual Pro grant (no money, charge_id "manual:<uuid>")
//   node scripts/pro-admin.mjs revoke <telegramId> [--all]        end MANUAL grants (--all: also paid Stars subscriptions)
//   node scripts/pro-admin.mjs refund <chargeId> --confirm        REAL refund via Bot API refundStarPayment (BOT_TOKEN from env)
// `--db <file>` selects the database. A refund without --confirm only reports what it would do. Charge ids are never printed in full.
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DAY = 86_400_000;
export const maskCharge = (id) =>
  typeof id === "string" && id.length > 8 ? `${id.slice(0, 3)}…${id.slice(-3)}` : "***";

function userOf(db, who) {
  const u = db
    .prepare("SELECT id, telegram_id FROM users WHERE telegram_id = ? OR id = ?")
    .get(String(who), String(who));
  if (!u) throw new Error(`foydalanuvchi topilmadi: ${who}`);
  return u;
}

/** Real Bot API call used only by `refund --confirm` (tests inject `opts.tg`). Never logs the token. */
async function defaultTg(method, body) {
  const token = process.env.BOT_TOKEN;
  if (!token) throw new Error("BOT_TOKEN muhitda yo'q");
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  return r.json();
}

export async function run(argv, dbPath, opts = {}) {
  const [cmd, a1, a2] = argv;
  const now = opts.now ?? Date.now();
  const db = new DatabaseSync(dbPath);
  try {
    if (cmd === "list") {
      const rows = db
        .prepare(
          "SELECT s.status, s.expires_at, s.charge_id, s.stars_amount, s.is_recurring, u.telegram_id FROM ai_subscriptions s JOIN users u ON u.id = s.user_id WHERE s.status IN ('active','cancelled') AND s.expires_at > ? ORDER BY s.expires_at",
        )
        .all(now);
      return {
        active: rows.map((r) => ({
          telegramId: r.telegram_id,
          status: r.status,
          expiresAt: new Date(r.expires_at).toISOString(),
          stars: r.stars_amount,
          recurring: !!r.is_recurring,
          charge: maskCharge(r.charge_id),
        })),
      };
    }
    if (cmd === "grant") {
      const days = a2 === undefined ? 30 : Number(a2);
      if (!Number.isInteger(days) || days < 1 || days > 366)
        throw new Error(`yaroqsiz kunlar soni: ${a2}`);
      const u = userOf(db, a1);
      const id = randomUUID();
      db.prepare(
        "INSERT INTO ai_subscriptions (id, user_id, plan, status, starts_at, expires_at, is_recurring, charge_id, last_charge_id, stars_amount, invoice_payload, created_at, updated_at) VALUES (?, ?, 'pro', 'active', ?, ?, 0, ?, NULL, 0, 'manual', ?, ?)",
      ).run(id, u.id, now, now + days * DAY, `manual:${id}`, now, now);
      return {
        ok: true,
        telegramId: u.telegram_id,
        expiresAt: new Date(now + days * DAY).toISOString(),
      };
    }
    if (cmd === "revoke") {
      const u = userOf(db, a1);
      const all = argv.includes("--all");
      const r = db
        .prepare(
          `UPDATE ai_subscriptions SET status = 'expired', expires_at = MIN(expires_at, ?), updated_at = ? WHERE user_id = ? AND status IN ('active','cancelled') ${all ? "" : "AND charge_id LIKE 'manual:%'"}`,
        )
        .run(now, now, u.id);
      return { ok: true, revoked: Number(r.changes) };
    }
    if (cmd === "refund") {
      const pay = db
        .prepare(
          "SELECT p.id, p.status, p.subscription_id, p.stars_amount, u.telegram_id FROM ai_payments p JOIN users u ON u.id = p.user_id WHERE p.charge_id = ?",
        )
        .get(String(a1 ?? ""));
      if (!pay) return { ok: false, error: "payment_not_found" };
      if (pay.status !== "paid") return { ok: false, error: `payment_${pay.status}` };
      if (!argv.includes("--confirm"))
        return {
          ok: false,
          error: "confirm_required",
          wouldRefund: {
            telegramId: pay.telegram_id,
            stars: pay.stars_amount,
            charge: maskCharge(a1),
          },
        };
      const tg = opts.tg ?? defaultTg;
      const r = await tg("refundStarPayment", {
        user_id: Number(pay.telegram_id),
        telegram_payment_charge_id: String(a1),
      });
      if (!r?.ok)
        return {
          ok: false,
          error: "telegram_refused",
          description: String(r?.description ?? "").slice(0, 120),
        };
      db.prepare("UPDATE ai_payments SET status = 'refunded', refunded_at = ? WHERE id = ?").run(
        now,
        pay.id,
      );
      if (pay.subscription_id)
        db.prepare(
          "UPDATE ai_subscriptions SET status = 'refunded', expires_at = MIN(expires_at, ?), updated_at = ? WHERE id = ?",
        ).run(now, now, pay.subscription_id);
      return {
        ok: true,
        refunded: { telegramId: pay.telegram_id, stars: pay.stars_amount, charge: maskCharge(a1) },
      };
    }
    throw new Error(
      "buyruq: list | grant <telegramId> [kun] | revoke <telegramId> [--all] | refund <chargeId> --confirm",
    );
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
  run(args, db)
    .then((r) => console.log(JSON.stringify(r)))
    .catch((e) => {
      console.error("xato:", e.message);
      process.exitCode = 1;
    });
}
