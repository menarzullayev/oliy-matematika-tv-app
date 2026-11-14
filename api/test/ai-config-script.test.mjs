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
