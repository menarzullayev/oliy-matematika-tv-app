/** Brings a (copied) SQLite DB up to the AI schema: ai_quota migration, ai_provider and user_reply_lang migrations (idempotent). */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// [workstream U] unit tests never create Telegram topics (no getMe / createForumTopic network calls); topic tests turn it on explicitly
process.env.AI_TOPICS ??= "0";

const mig = (name) =>
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      "..",
      "prisma",
      "migrations",
      name,
      "migration.sql",
    ),
    "utf8",
  );

/** `raw` is a node:sqlite DatabaseSync. */
export function ensureAiSchema(raw) {
  const tables = new Set(
    raw
      .prepare("select name from sqlite_master where type='table'")
      .all()
      .map((r) => r.name),
  );
  if (!tables.has("ai_jobs")) raw.exec(mig("20261114150000_ai_quota"));
  const cols = new Set(
    raw
      .prepare("pragma table_info(ai_config)")
      .all()
      .map((c) => c.name),
  );
  if (!cols.has("provider")) raw.exec(mig("20261115100000_ai_provider"));
  const userCols = new Set(
    raw
      .prepare("pragma table_info(users)")
      .all()
      .map((c) => c.name),
  );
  if (!userCols.has("reply_lang")) raw.exec(mig("20261115120000_user_reply_lang"));
  if (!tables.has("practice_questions")) raw.exec(mig("20261115130000_practice_questions")); // [workstream G]
  if (!tables.has("daily_posts")) raw.exec(mig("20261115140000_daily_posts")); // [workstream K]
  if (!tables.has("ai_subscriptions")) raw.exec(mig("20261115140000_ai_pro_stars")); // [workstream P] Pro/Stars: ai_subscriptions, ai_payments, ai_jobs.priority
  if (!tables.has("ai_feedback")) raw.exec(mig("20261116090000_ai_feedback_referral")); // [workstream F2] feedback + referral + bonus
  if (!tables.has("user_topics")) raw.exec(mig("20261115140000_user_topics")); // [workstream U]
}
