/**
 * "Kun masalasi" (daily problem channel post) — pure helpers, no I/O. [workstream K]
 *
 * One post per Asia/Tashkent date (`daily_posts.date` is unique). Timeline of a day:
 *   07:40  generate (Python: Sonnet writes, Sonnet solves, Opus verifies) -> status `ready`
 *   08:00  post the problem to the channel (inline button "Yechimni botda ko'rish" -> ?start=daily_<date>) -> `posted`
 *   20:00  reveal the verified short solution as a reply to the morning post -> `revealed`
 * Crash safety: a step is CLAIMED in the database (`posting` / `revealing`) before Telegram is called, so a restart can never send
 * twice. A claim left behind by a crash is `uncertain`: the admins are told to look at the channel, nothing is resent by itself.
 */
import { TZ_OFFSET_MS } from "../domain/quota";

export const DAILY_SYSTEM_TELEGRAM_ID = "system:daily"; // owner of the system jobs (blocked, never contacted)
export const GENERATE_FROM_MIN = 7 * 60 + 40; // minutes after Tashkent midnight
export const POST_FROM_MIN = 8 * 60;
export const POST_UNTIL_MIN = 19 * 60; // an unposted problem after this is skipped (the reveal is at 20:00)
export const REVEAL_FROM_MIN = 20 * 60;
export const MIN_REVEAL_GAP_MS = 60 * 60_000; // never reveal sooner than this after the problem
export const STALE_GENERATING_MS = 25 * 60_000;
export const STALE_SENDING_MS = 10 * 60_000;
export const RETRY_AFTER_MS = 30 * 60_000; // failed generation: one automatic retry after this
export const SEND_RETRY_MS = 15 * 60_000; // Telegram refused a send: try again after this
export const MAX_GENERATE_ATTEMPTS = 2;
export const MAX_POST_CHARS = 3900;
export const PREVIOUS_LIMIT = 60;

export type DailyStatus =
  | "generating"
  | "ready"
  | "posting"
  | "posted"
  | "revealing"
  | "revealed"
  | "failed"
  | "skipped"
  | "uncertain";

export const DAILY_TEXT = {
  button: "Yechimni botda ko'rish",
  deepLinkPrefix: "daily_",
  alertFailed: (date: string, why: string) =>
    `⚠️ Kun masalasi (${date}) tayyorlanmadi: ${why}. Qo'lda: node scripts/daily-post.mjs --date ${date} --force`,
  alertUncertain: (date: string, step: string) =>
    `⚠️ Kun masalasi (${date}): "${step}" yuborilganmi-yo'qmi noma'lum (jarayon yoki tarmoq uzildi). Kanalni tekshiring; kerak bo'lsa: node scripts/daily-post.mjs --date ${date} --force`,
  alertSend: (date: string, step: string, why: string) =>
    `⚠️ Kun masalasi (${date}): ${step} yuborilmadi (${why}). 15 daqiqadan keyin qayta uriniladi.`,
  alertSkipped: (date: string) =>
    `⚠️ Kun masalasi (${date}) 19:00 gacha kanalga chiqmadi va o'tkazib yuborildi.`,
} as const;

export interface DailyRowLite {
  status: string;
  attempts: number;
  updatedAt: number; // ms
  postedAt: number | null; // ms
  error?: string | null;
}

export type DailyAct =
  | { act: "none"; why: string }
  | { act: "generate" }
  | { act: "retry" } // failed generation, automatic retry
  | { act: "post" }
  | { act: "reveal" }
  | { act: "skip" } // problem never went out before POST_UNTIL
  | { act: "recover"; step: "generating" | "posting" | "revealing" };

export const isDailyDate = (s: unknown): s is string => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** Tashkent calendar date (YYYY-MM-DD) of an instant. */
export function tashkentDate(now: Date): string {
  return new Date(now.getTime() + TZ_OFFSET_MS).toISOString().slice(0, 10);
}

/** Minutes after Tashkent midnight. */
export function tashkentMinutes(now: Date): number {
  const l = new Date(now.getTime() + TZ_OFFSET_MS);
  return l.getUTCHours() * 60 + l.getUTCMinutes();
}

/** `/start daily_<date>` payload -> date, or null (for the bot's start handler). */
export function parseDailyStart(payload: string): string | null {
  const m = /^daily_(\d{4}-\d{2}-\d{2})$/.exec(String(payload));
  return m && isDailyDate(m[1]) ? m[1] : null;
}

export function dailyLink(botUsername: string, date: string): string {
  return `https://t.me/${botUsername}?start=${DAILY_TEXT.deepLinkPrefix}${date}`;
}

/** Inline keyboard of the morning post (a URL button: it works in channels, where callback buttons would need the bot as admin). */
export function dailyKeyboard(
  botUsername: string,
  date: string,
): { inline_keyboard: { text: string; url: string }[][] } | undefined {
  if (!botUsername || !isDailyDate(date)) return undefined;
  return { inline_keyboard: [[{ text: DAILY_TEXT.button, url: dailyLink(botUsername, date) }]] };
}

/** Normalised stem for the cheap duplicate guard on the API side (the Python worker does the real comparison). */
export function normStem(s: string): string {
  return String(s ?? "")
    .normalize("NFKC")
    .replace(/−/g, "-")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** What to do for a date right now. Pure: the caller performs the step and re-checks through an atomic claim. */
export function decideDaily(i: {
  minutes: number;
  nowMs: number;
  row: DailyRowLite | null;
  force?: boolean;
  forceReveal?: boolean;
}): DailyAct {
  const { minutes, nowMs, row } = i;
  const inGenWindow = i.force || (minutes >= GENERATE_FROM_MIN && minutes < POST_UNTIL_MIN);
  if (!row)
    return inGenWindow
      ? { act: "generate" }
      : { act: "none", why: minutes < GENERATE_FROM_MIN ? "too_early" : "too_late" };
  const age = nowMs - row.updatedAt;
  switch (row.status) {
    case "generating":
      return age > STALE_GENERATING_MS
        ? { act: "recover", step: "generating" }
        : { act: "none", why: "generating" };
    case "failed":
      return i.force ||
        (row.attempts < MAX_GENERATE_ATTEMPTS && age >= RETRY_AFTER_MS && inGenWindow)
        ? { act: "retry" }
        : { act: "none", why: "failed" };
    case "ready": {
      if (!i.force && minutes >= POST_UNTIL_MIN) return { act: "skip" };
      if (!i.force && minutes < POST_FROM_MIN) return { act: "none", why: "wait_post_time" };
      if (row.error && age < SEND_RETRY_MS && !i.force) return { act: "none", why: "send_backoff" };
      return { act: "post" };
    }
    case "posting":
      return age > STALE_SENDING_MS
        ? { act: "recover", step: "posting" }
        : { act: "none", why: "posting" };
    case "posted": {
      const due =
        i.forceReveal ||
        (minutes >= REVEAL_FROM_MIN &&
          nowMs - (row.postedAt ?? row.updatedAt) >= MIN_REVEAL_GAP_MS);
      if (!due) return { act: "none", why: "wait_reveal_time" };
      if (row.error && age < SEND_RETRY_MS && !i.forceReveal)
        return { act: "none", why: "send_backoff" };
      return { act: "reveal" };
    }
    case "revealing":
      return age > STALE_SENDING_MS
        ? { act: "recover", step: "revealing" }
        : { act: "none", why: "revealing" };
    default:
      return { act: "none", why: row.status }; // revealed | skipped | uncertain: finished or waiting for a human (--force)
  }
}

/** Channel id from env: empty/unset = feature OFF. Accepts -100123..., or @name. */
export function parseChannelId(v: string | undefined): string {
  const s = String(v ?? "").trim();
  return /^(-?\d{5,20}|@[A-Za-z][A-Za-z0-9_]{3,31})$/.test(s) ? s : "";
}
