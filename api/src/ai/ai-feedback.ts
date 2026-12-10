/**
 * [workstream F] Solution feedback: 👍/👎 buttons, 👎 reason buttons, message reactions, Opus re-check requests and the
 * admin quality metric.
 *
 * - callback_data: `fb:<jobId>:<code>`; code u = 👍, d = 👎, w/c/f/o = reason (wrong / confusing / format / other).
 * - one row per (job, user) in ai_feedback; repeating the same action is a no-op ("idempotent"); only the job's owner can rate
 *   and only a solved image_solve job can be rated.
 * - 👎 + "wrong" files a re-check request (recheck_status = "requested"); scripts/ai-recheck.mjs executes it (Opus verify,
 *   cost added to the original job so it lands in the monthly budget under the existing kind).
 * - message reactions (Bot API 7.0 `message_reaction`; the webhook's allowed_updates MUST include "message_reaction"):
 *   ❤ 👍 🔥 => up, 👎 💩 => down, on the message id recorded in the job meta (`resultMsgId`).
 */
import type { PrismaService } from "../prisma/prisma.service";
import { shareButton } from "./infrastructure/share";
import {
  applyReactionWith,
  qualityMetricsWith,
  reactionEmojis,
  reactionSentiment,
  setRatingWith,
  setReasonWith,
  summarizeFeedback,
  type FbRating,
  type FbReason,
  type FeedbackRow,
  type QualitySummary,
  type ReactionInput,
} from "./application/feedback";
import { PrismaFeedbackStore } from "./infrastructure/feedback-store";

export const FB_PREFIX = "fb:";
export type {
  FbRating,
  FbReason,
  FeedbackRow,
  QualitySummary,
  ReactionInput,
} from "./application/feedback";
export { reactionEmojis, reactionSentiment, summarizeFeedback } from "./application/feedback";

const CODE_RATING: Record<string, FbRating> = { u: "up", d: "down" };
const CODE_REASON: Record<string, FbReason> = {
  w: "wrong",
  c: "confusing",
  f: "format",
  o: "other",
};
const REASON_LABEL: Record<FbReason, string> = {
  wrong: "Noto'g'ri javob",
  confusing: "Tushunarsiz",
  format: "Format buziq",
  other: "Boshqa",
};
const REASON_CODE: Record<FbReason, string> = {
  wrong: "w",
  confusing: "c",
  format: "f",
  other: "o",
};

export const FB_TEXT = {
  up: "👍",
  down: "👎",
  thanksUp: "Rahmat! 🙏",
  askReason: "Afsus. Nima bo'lganini tanlang:",
  thanksReason: "Rahmat, fikringiz qabul qilindi.",
  thanksWrong: "Rahmat, javobni qayta tekshiramiz.",
  dup: "Fikringiz allaqachon qayd etilgan.",
  gone: "Bu tugma sizga tegishli emas yoki eskirgan.",
  needDown: "Avval 👎 ni bosing.",
  unknown: "Noma'lum tugma",
};

export const fbData = (jobId: string, code: string): string => `${FB_PREFIX}${jobId}:${code}`;

/** callback_data -> {jobId, kind} or null (strict uuid + known code). */
export function parseFbData(
  data: string,
): { jobId: string; action: "up" | "down" | FbReason } | null {
  const m = /^fb:([0-9a-f-]{36}):([a-z])$/.exec(String(data));
  if (!m) return null;
  const action = CODE_RATING[m[2]] ?? CODE_REASON[m[2]];
  return action ? { jobId: m[1], action } : null;
}

type Button = Record<string, unknown>;
export interface Markup {
  inline_keyboard: Button[][];
}

/** The compact row under a solution: 👍 👎 + "📤 Ulashish" url button. */
export function feedbackRow(jobId: string, userId?: string, handle?: string | null): Button[] {
  const row: Button[] = [
    { text: FB_TEXT.up, callback_data: fbData(jobId, "u") },
    { text: FB_TEXT.down, callback_data: fbData(jobId, "d") },
  ];
  if (userId) row.push(shareButton(userId, handle));
  return row;
}

export function reasonRows(jobId: string): Button[][] {
  const b = (r: FbReason): Button => ({
    text: REASON_LABEL[r],
    callback_data: fbData(jobId, REASON_CODE[r]),
  });
  return [
    [b("wrong"), b("confusing")],
    [b("format"), b("other")],
  ];
}

/** True for a row that is ours (a feedback button or the share url button). */
export function isFeedbackRow(row: Button[]): boolean {
  return row.some(
    (b) =>
      String(b.callback_data ?? "").startsWith(FB_PREFIX) ||
      String(b.url ?? "").startsWith("https://t.me/share/url"),
  );
}

/** Existing keyboard + the feedback row appended (the other rows stay untouched). */
export function withFeedbackRow(
  markup: { inline_keyboard: unknown[][] } | undefined,
  jobId: string,
  userId?: string,
  handle?: string | null,
): Markup {
  return {
    inline_keyboard: [
      ...((markup?.inline_keyboard ?? []) as Button[][]),
      feedbackRow(jobId, userId, handle),
    ],
  };
}

/** Existing keyboard with every feedback/share row replaced by `rows`. */
export function replaceFeedbackRows(markup: Markup | undefined, rows: Button[][]): Markup {
  return {
    inline_keyboard: [...(markup?.inline_keyboard ?? []).filter((r) => !isFeedbackRow(r)), ...rows],
  };
}

// ───────────── reactions ─────────────

/** Emojis of a ReactionType[] (custom/paid reactions are ignored). */

// ───────────── store ─────────────

async function ownedJob(prisma: PrismaService, telegramId: string, jobId: string) {
  const userId = await new PrismaFeedbackStore(prisma).doneJobOwnedBy(telegramId, jobId);
  return userId ? { id: userId } : null;
}

export interface FeedbackOutcome {
  toast: string;
  /** Set when the keyboard should change: rows replacing the feedback/share row. */
  rows?: Button[][];
  changed: boolean;
}

/** Applies a rating (create / switch / no-op). Never throws on a concurrent insert. */
export async function setRating(
  prisma: PrismaService,
  userId: string,
  jobId: string,
  rating: FbRating,
  source: "button" | "reaction",
): Promise<boolean> {
  return setRatingWith(new PrismaFeedbackStore(prisma), userId, jobId, rating, source);
}

/** Stores the reason of a 👎. "wrong" files the Opus re-check request (once; a finished/running one is kept). */
export async function setReason(
  prisma: PrismaService,
  userId: string,
  jobId: string,
  reason: FbReason,
): Promise<"ok" | "dup" | "need_down"> {
  return setReasonWith(new PrismaFeedbackStore(prisma), userId, jobId, reason);
}

/** Inline-button handler (owner only). The caller edits the keyboard with `rows`. */
export async function handleFeedbackCallback(
  prisma: PrismaService,
  from: { id: number },
  data: string,
  handle?: string | null,
): Promise<FeedbackOutcome & { jobId?: string; userId?: string }> {
  const p = parseFbData(data);
  if (!p) return { toast: FB_TEXT.unknown, changed: false };
  const owned = await ownedJob(prisma, String(from.id), p.jobId);
  if (!owned) return { toast: FB_TEXT.gone, changed: false };
  const user = owned;
  const share: Button[][] = [[shareButton(user.id, handle)]];
  const ctx = { jobId: p.jobId, userId: user.id };
  if (p.action === "up") {
    const changed = await setRating(prisma, user.id, p.jobId, "up", "button");
    return { ...ctx, toast: changed ? FB_TEXT.thanksUp : FB_TEXT.dup, rows: share, changed };
  }
  if (p.action === "down") {
    const changed = await setRating(prisma, user.id, p.jobId, "down", "button");
    const cur = await new PrismaFeedbackStore(prisma).find(p.jobId, user.id);
    // a repeated 👎 that already has a reason closes the keyboard; otherwise the reasons are (still) offered
    if (!changed && cur?.reason) return { ...ctx, toast: FB_TEXT.dup, rows: share, changed };
    return { ...ctx, toast: FB_TEXT.askReason, rows: reasonRows(p.jobId), changed };
  }
  const r = await setReason(prisma, user.id, p.jobId, p.action);
  if (r === "need_down") return { ...ctx, toast: FB_TEXT.needDown, changed: false };
  if (r === "dup") return { ...ctx, toast: FB_TEXT.dup, rows: share, changed: false };
  return {
    ...ctx,
    toast: p.action === "wrong" ? FB_TEXT.thanksWrong : FB_TEXT.thanksReason,
    rows: share,
    changed: true,
  };
}

/** Message reaction -> feedback of the job whose result message it is. Unknown message / mixed sentiment => ignored. */
export async function applyReaction(
  prisma: PrismaService,
  r: ReactionInput,
): Promise<"ignored" | "recorded" | "duplicate"> {
  return applyReactionWith(new PrismaFeedbackStore(prisma), r);
}

// ───────────── admin quality metric ─────────────

export async function qualityMetrics(
  prisma: PrismaService,
  now = new Date(),
  days = 7,
): Promise<QualitySummary & { recheck: Record<string, number> }> {
  return qualityMetricsWith(new PrismaFeedbackStore(prisma), now, days);
}
