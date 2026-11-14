/** Brings a (copied) SQLite DB up to the AI schema: ai_quota migration, then ai_provider migration (idempotent). */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const mig = (name) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "prisma", "migrations", name, "migration.sql"), "utf8");

/** `raw` is a node:sqlite DatabaseSync. */
export function ensureAiSchema(raw) {
  const tables = new Set(raw.prepare("select name from sqlite_master where type='table'").all().map((r) => r.name));
  if (!tables.has("ai_jobs")) raw.exec(mig("20261114150000_ai_quota"));
  const cols = new Set(raw.prepare("pragma table_info(ai_config)").all().map((c) => c.name));
  if (!cols.has("provider")) raw.exec(mig("20261115100000_ai_provider"));
}
