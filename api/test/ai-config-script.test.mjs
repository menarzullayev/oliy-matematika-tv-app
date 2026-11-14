import { test } from "node:test";
import assert from "node:assert";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { run } from "../scripts/ai-config.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const mk = () => {
  const d = mkdtempSync(join(tmpdir(), "aicfg-"));
  const p = join(d, "t.db");
  const db = new DatabaseSync(p);
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY)");
  db.exec(readFileSync(join(here, "..", "prisma", "migrations", "20261114150000_ai_quota", "migration.sql"), "utf8"));
  db.close();
  return { d, p };
};

test("standart: o'chiq (fail-closed); enable/disable; set chegaralari", () => {
  const { d, p } = mk();
  try {
    assert.equal(run(["show"], p).enabled, false);
    assert.equal(run(["enable"], p).enabled, true);
    assert.equal(run(["disable"], p).enabled, false);
    const r = run(["set", "monthlyBudgetUsd", "75"], p);
    assert.equal(r.monthlyBudgetUsd, 75);
    assert.equal(run(["set", "dailyFreeLimit", "5"], p).dailyFreeLimit, 5);
    for (const bad of [["set", "dailyFreeLimit", "2.5"], ["set", "dailyFreeLimit", "-1"], ["set", "monthlyBudgetUsd", "abc"], ["set", "nomalum", "1"], ["yoq"]]) {
      assert.throws(() => run(bad, p), undefined, bad.join(" "));
    }
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("show: oylik xarajat va ishlar soni (millisekund sanalar); o'tgan oy hisobga kirmaydi", () => {
  const { d, p } = mk();
  try {
    const db = new DatabaseSync(p);
    db.exec("INSERT INTO users(id) VALUES ('u1')");
    const ins = db.prepare("INSERT INTO ai_jobs (id, user_id, kind, status, cost_usd, created_at) VALUES (?, 'u1', 'image_solve', 'done', ?, ?)");
    ins.run("a", 0.05, Date.now());
    ins.run("b", 0.1, Date.now() - 1000);
    ins.run("old", 9, Date.now() - 62 * 86400000); // ikki oy oldin
    db.close();
    const r = run(["show"], p);
    assert.equal(r.monthJobs, 2);
    assert.equal(r.monthSpentUsd, 0.15);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
