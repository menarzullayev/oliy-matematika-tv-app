/** [workstream F] scripts/ai-recheck.mjs: quality metric + re-check runner on a temp SQLite (fake python executor). */
import { test, beforeAll, afterAll } from "vitest";
import assert from "node:assert";
import { copyFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SEED_DB } from "./_harness.mjs";
import { ensureAiSchema } from "./_ai-schema.mjs";
import { run } from "../scripts/ai-recheck.mjs";

const skip = !existsSync(SEED_DB) && "seed DB yo'q";
const NOW = Date.UTC(2026, 10, 15, 10, 0, 0);
let dir, dbPath;

beforeAll(() => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "airc-"));
  dbPath = join(dir, "t.db");
  copyFileSync(SEED_DB, dbPath);
  const raw = new DatabaseSync(dbPath);
  ensureAiSchema(raw);
  raw.close();
});
afterAll(() => dir && rmSync(dir, { recursive: true, force: true }));

function seed() {
  const raw = new DatabaseSync(dbPath);
  raw.exec("DELETE FROM ai_feedback; DELETE FROM ai_jobs; DELETE FROM ai_config;");
  raw
    .prepare(
      "INSERT INTO ai_config (id, enabled, monthly_budget_usd, provider, updated_at) VALUES ('singleton', 1, 50, 'subscription', ?)",
    )
    .run(NOW);
  const uid = "rc-user";
  raw
    .prepare(
      "INSERT OR IGNORE INTO users (id, telegram_id, full_name, updated_at) VALUES (?,?,?,?)",
    )
    .run(uid, "960001", "RC", NOW);
  const job = (id, meta, cost = 0.05) =>
    raw
      .prepare(
        "INSERT INTO ai_jobs (id, user_id, kind, status, cost_usd, meta, created_at) VALUES (?,?,?,?,?,?,?)",
      )
      .run(id, uid, "image_solve", "done", cost, JSON.stringify(meta), NOW - 1000);
  const fb = (id, jobId, rating, reason, status, at = NOW - 5000) =>
    raw
      .prepare(
        "INSERT INTO ai_feedback (id, job_id, user_id, rating, reason, recheck_status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)",
      )
      .run(id, jobId, uid, rating, reason, status, at, at);
  return { raw, job, fb };
}

test("quality: 👍 ulushi, top sabablar, 7 kun oynasi (script chiqishi)", { skip }, async () => {
  const { raw, job, fb } = seed();
  job("j1", {});
  job("j2", {});
  job("j3", {});
  job("j4", {});
  fb("f1", "j1", "up", null, null);
  fb("f2", "j2", "down", "wrong", "requested");
  fb("f3", "j3", "down", "wrong", "done");
  fb("f4", "j4", "down", "format", null, NOW - 9 * 86_400_000); // oynadan tashqari
  raw.close();
  const q = await run(["quality"], dbPath, { now: NOW });
  assert.deepEqual([q.days, q.total, q.up, q.down], [7, 3, 1, 2]);
  assert.equal(q.upShare, 1 / 3);
  assert.deepEqual(q.topReasons, [{ reason: "wrong", count: 2 }]);
  assert.deepEqual(q.recheck, { requested: 1, done: 1 });
  assert.equal((await run(["quality", "--days", "30"], dbPath, { now: NOW })).total, 4);
});

test(
  "run: so'rov bajariladi, xarajat ASL ishga qo'shiladi (yangi tur yo'q), meta'ga yoziladi, ikkinchi ishga tushirish hech narsa qilmaydi",
  { skip },
  async () => {
    const { raw, job, fb } = seed();
    job("j1", { statement: "x+1=3", solution: "x=3" }, 0.05);
    job("j2", { statement: "a", solution: "b" });
    fb("f1", "j1", "down", "wrong", "requested");
    fb("f2", "j2", "down", "format", null); // so'rov emas
    raw.close();
    const calls = [];
    const exec = async (a) => (
      calls.push(a),
      {
        status: "ok",
        verdict: "incorrect",
        issues: "sign error",
        independent_answer: "x=2",
        cost_usd: 0.04,
      }
    );
    assert.deepEqual(await run(["run", "--dry-run"], dbPath, { now: NOW, exec }), {
      dryRun: true,
      wouldRun: ["j1"],
    });
    assert.equal(calls.length, 0);
    const r = await run(["run"], dbPath, { now: NOW, exec });
    assert.deepEqual(r.results, [
      { jobId: "j1", status: "done", verdict: "incorrect", costUsd: 0.04 },
    ]);
    assert.deepEqual(calls, [{ statement: "x+1=3", solution: "x=3", provider: "subscription" }]);
    const chk = new DatabaseSync(dbPath);
    const f = chk
      .prepare(
        "SELECT recheck_status s, recheck_verdict v, recheck_note n, recheck_cost_usd c FROM ai_feedback WHERE id='f1'",
      )
      .get();
    assert.deepEqual({ ...f }, { s: "done", v: "incorrect", n: "sign error", c: 0.04 });
    const j = chk.prepare("SELECT kind, cost_usd c, meta FROM ai_jobs WHERE id='j1'").get();
    chk.close();
    assert.equal(j.kind, "image_solve");
    assert.ok(Math.abs(j.c - 0.09) < 1e-9);
    assert.equal(JSON.parse(j.meta).recheckCost, 0.04);
    assert.equal(JSON.parse(j.meta).solution, "x=3", "avvalgi meta saqlandi");
    assert.equal((await run(["run"], dbPath, { now: NOW, exec })).ran, 0, "idempotent");
    assert.equal(calls.length, 1);
  },
);

test(
  "run salbiy: model xatosi -> failed (qayta urinish faqat --retry-failed); saqlangan yechim yo'q; byudjet tugagan; noma'lum buyruq",
  { skip },
  async () => {
    let { raw, job, fb } = seed();
    job("j1", { statement: "a", solution: "b" });
    job("j2", {}); // yechim saqlanmagan
    fb("f1", "j1", "down", "wrong", "requested");
    fb("f2", "j2", "down", "wrong", "requested");
    raw.close();
    let n = 0;
    const bad = async () => (n++, { status: "error", error: "opus: timeout", cost_usd: 0.01 });
    const r = await run(["run"], dbPath, { now: NOW, exec: bad });
    assert.deepEqual(
      r.results.map((x) => x.status),
      ["failed", "failed"],
    );
    assert.equal(n, 1, "saqlangan yechimi yo'q ish uchun model chaqirilmadi");
    assert.equal(
      (await run(["run"], dbPath, { now: NOW, exec: bad })).ran,
      0,
      "failed o'zi qayta urinilmaydi",
    );
    const ok = async () => ({ status: "ok", verdict: "correct", issues: "", cost_usd: 0.02 });
    const retried = await run(["run", "--retry-failed"], dbPath, { now: NOW, exec: ok });
    assert.equal(retried.results.find((x) => x.jobId === "j1").verdict, "correct");
    // eskirgan 'running' qayta olinadi, yangi 'running' olinmaydi
    ({ raw, job, fb } = seed());
    job("j1", { statement: "a", solution: "b" });
    job("j2", { statement: "a", solution: "b" });
    fb("f1", "j1", "down", "wrong", "running");
    fb("f2", "j2", "down", "wrong", "running");
    raw.prepare("UPDATE ai_feedback SET recheck_at = ? WHERE id='f1'").run(NOW - 20 * 60_000);
    raw.prepare("UPDATE ai_feedback SET recheck_at = ? WHERE id='f2'").run(NOW - 60_000);
    raw.close();
    assert.deepEqual(
      (await run(["run"], dbPath, { now: NOW, exec: ok })).results.map((x) => x.jobId),
      ["j1"],
    );
    // byudjet
    ({ raw, job, fb } = seed());
    job("j1", { statement: "a", solution: "b" }, 60);
    fb("f1", "j1", "down", "wrong", "requested");
    raw.close();
    assert.deepEqual(await run(["run"], dbPath, { now: NOW, exec: ok }), {
      ran: 0,
      skipped: "budget",
      spentUsd: 60,
    });
    await assert.rejects(run(["nope"], dbPath, { now: NOW }), /buyruq/);
  },
);
