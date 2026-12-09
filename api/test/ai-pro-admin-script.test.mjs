/** [workstream P] scripts/pro-admin.mjs: grant / revoke / list / refund (fake Telegram; NO real money). */
import { test } from "node:test";
import assert from "node:assert";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { run, maskCharge } from "../scripts/pro-admin.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const mig = (n) =>
  readFileSync(join(here, "..", "prisma", "migrations", n, "migration.sql"), "utf8");
const DAY = 86_400_000;
const NOW = Date.parse("2026-11-15T10:00:00Z");

const mk = () => {
  const d = mkdtempSync(join(tmpdir(), "proadm-"));
  const p = join(d, "t.db");
  const db = new DatabaseSync(p);
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY, telegram_id TEXT UNIQUE)");
  db.exec(mig("20261114150000_ai_quota"));
  db.exec(mig("20261115140000_ai_pro_stars"));
  db.prepare("INSERT INTO users VALUES ('u1','111'), ('u2','222')").run();
  db.close();
  return { d, p };
};
const q = (p, sql, ...a) => {
  const db = new DatabaseSync(p);
  try {
    return db.prepare(sql).all(...a);
  } finally {
    db.close();
  }
};

test("grant: qo'lda Pro (pulsiz), list ko'rsatadi, revoke tugatadi; charge niqoblangan", async () => {
  const { d, p } = mk();
  try {
    const g = await run(["grant", "111", "7"], p, { now: NOW });
    assert.equal(g.ok, true);
    assert.equal(g.expiresAt, new Date(NOW + 7 * DAY).toISOString());
    const row = q(p, "SELECT * FROM ai_subscriptions")[0];
    assert.equal(row.status, "active");
    assert.equal(row.stars_amount, 0);
    assert.match(row.charge_id, /^manual:/);
    assert.equal(row.expires_at, NOW + 7 * DAY, "Prisma kutadigan ms butun son");
    const l = await run(["list"], p, { now: NOW });
    assert.equal(l.active.length, 1);
    assert.equal(l.active[0].telegramId, "111");
    assert.ok(!JSON.stringify(l).includes(row.charge_id), "to'liq charge id chiqmaydi");
    assert.deepEqual(await run(["revoke", "111"], p, { now: NOW + DAY }), { ok: true, revoked: 1 });
    assert.equal((await run(["list"], p, { now: NOW + DAY })).active.length, 0);
    assert.equal(q(p, "SELECT status FROM ai_subscriptions")[0].status, "expired");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("grant NEGATIV: noma'lum foydalanuvchi, yaroqsiz kunlar, noma'lum buyruq", async () => {
  const { d, p } = mk();
  try {
    await assert.rejects(() => run(["grant", "999"], p), /topilmadi/);
    for (const bad of ["0", "-3", "abc", "1.5", "400"])
      await assert.rejects(() => run(["grant", "111", bad], p), /yaroqsiz/, bad);
    await assert.rejects(() => run(["nuke"], p), /buyruq/);
    assert.equal(q(p, "SELECT COUNT(*) n FROM ai_subscriptions")[0].n, 0);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("revoke: faqat qo'lda berilganlar; to'langan obunaga --all kerak", async () => {
  const { d, p } = mk();
  try {
    const db = new DatabaseSync(p);
    db.prepare(
      "INSERT INTO ai_subscriptions (id,user_id,status,starts_at,expires_at,is_recurring,charge_id,stars_amount,invoice_payload,created_at,updated_at) VALUES ('s1','u1','active',?,?,1,'paidcharge_123456',400,'pl',?,?)",
    ).run(NOW, NOW + 20 * DAY, NOW, NOW);
    db.close();
    assert.deepEqual(await run(["revoke", "111"], p, { now: NOW }), { ok: true, revoked: 0 });
    assert.equal(q(p, "SELECT status FROM ai_subscriptions")[0].status, "active");
    assert.deepEqual(await run(["revoke", "111", "--all"], p, { now: NOW }), {
      ok: true,
      revoked: 1,
    });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

const seedPaid = (p) => {
  const db = new DatabaseSync(p);
  db.prepare(
    "INSERT INTO ai_subscriptions (id,user_id,status,starts_at,expires_at,is_recurring,charge_id,stars_amount,invoice_payload,created_at,updated_at) VALUES ('s1','u1','active',?,?,1,'paidcharge_123456',400,'pl',?,?)",
  ).run(NOW, NOW + 20 * DAY, NOW, NOW);
  db.prepare(
    "INSERT INTO ai_payments (id,user_id,subscription_id,charge_id,stars_amount,currency,invoice_payload,status,created_at) VALUES ('p1','u1','s1','paidcharge_123456',400,'XTR','pl','paid',?)",
  ).run(NOW);
  db.close();
};

test("refund: --confirm yo'q => Telegram'ga HECH NARSA, faqat nima bo'lishi ko'rsatiladi (charge niqoblangan)", async () => {
  const { d, p } = mk();
  try {
    seedPaid(p);
    const calls = [];
    const r = await run(["refund", "paidcharge_123456"], p, {
      now: NOW,
      tg: async (m, b) => (calls.push([m, b]), { ok: true }),
    });
    assert.equal(r.ok, false);
    assert.equal(r.error, "confirm_required");
    assert.equal(calls.length, 0);
    assert.ok(!JSON.stringify(r).includes("paidcharge_123456"));
    assert.equal(r.wouldRefund.charge, maskCharge("paidcharge_123456"));
    assert.equal(q(p, "SELECT status FROM ai_payments")[0].status, "paid");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("refund --confirm: refundStarPayment chaqiriladi, to'lov+obuna 'refunded'; Telegram rad etsa o'zgarmaydi; takror rad", async () => {
  const { d, p } = mk();
  try {
    seedPaid(p);
    const refused = await run(["refund", "paidcharge_123456", "--confirm"], p, {
      now: NOW,
      tg: async () => ({ ok: false, description: "nope" }),
    });
    assert.equal(refused.error, "telegram_refused");
    assert.equal(q(p, "SELECT status FROM ai_payments")[0].status, "paid");
    const calls = [];
    const ok = await run(["refund", "paidcharge_123456", "--confirm"], p, {
      now: NOW,
      tg: async (m, b) => (calls.push([m, b]), { ok: true, result: true }),
    });
    assert.equal(ok.ok, true);
    assert.deepEqual(calls, [
      ["refundStarPayment", { user_id: 111, telegram_payment_charge_id: "paidcharge_123456" }],
    ]);
    assert.equal(q(p, "SELECT status FROM ai_payments")[0].status, "refunded");
    const s = q(p, "SELECT status, expires_at FROM ai_subscriptions")[0];
    assert.equal(s.status, "refunded");
    assert.equal(s.expires_at, NOW);
    assert.equal(
      (
        await run(["refund", "paidcharge_123456", "--confirm"], p, {
          tg: async () => ({ ok: true }),
        })
      ).error,
      "payment_refunded",
    );
    assert.equal(
      (await run(["refund", "nonexistent", "--confirm"], p, { tg: async () => ({ ok: true }) }))
        .error,
      "payment_not_found",
    );
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
