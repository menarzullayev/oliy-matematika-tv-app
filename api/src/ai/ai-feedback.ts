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

export const FB_PREFIX = "fb:";
export type FbRating = "up" | "down";
export type FbReason = "wrong" | "confusing" | "format" | "other";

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

const POSITIVE = new Set(["❤", "👍", "🔥"]);
const NEGATIVE = new Set(["👎", "💩"]);
const normEmoji = (e: unknown): string => String(e ?? "").replace(/️/g, "");

/** Emojis of a ReactionType[] (custom/paid reactions are ignored). */
export function reactionEmojis(list: unknown): string[] {
  return (Array.isArray(list) ? list : [])
    .filter((r) => r && r.type === "emoji")
    .map((r) => normEmoji(r.emoji));
}

/**
 * Sentiment of a reaction change: looks only at emojis ADDED by this update (old -> new). Mixed or unmapped => null
 * (ignored); removing a reaction never deletes feedback.
 */
export function reactionSentiment(newReaction: unknown, oldReaction: unknown): FbRating | null {
  const old = new Set(reactionEmojis(oldReaction));
  const added = reactionEmojis(newReaction).filter((e) => !old.has(e));
  const pos = added.some((e) => POSITIVE.has(e));
  const neg = added.some((e) => NEGATIVE.has(e));
  if (pos === neg) return null;
  return pos ? "up" : "down";
}

// ───────────── store ─────────────

const FEEDBACK_KIND = "image_solve";

async function ownedJob(prisma: PrismaService, telegramId: string, jobId: string) {
  const user = await prisma.user.findUnique({ where: { telegramId } });
  if (!user) return null;
  const job = await prisma.aiJob.findFirst({
    where: { id: jobId, userId: user.id, kind: FEEDBACK_KIND, status: "done" },
  });
  return job ? { user, job } : null;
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
  const where = { jobId_userId: { jobId, userId } };
  const cur = await prisma.aiFeedback.findUnique({ where });
  if (cur?.rating === rating) return false;
  if (!cur) {
    try {
      await prisma.aiFeedback.create({ data: { jobId, userId, rating, source } });
      return true;
    } catch {
      const again = await prisma.aiFeedback.findUnique({ where });
      if (again?.rating === rating) return false;
      if (!again) throw new Error("feedback_insert_failed");
    }
  }
  // switch of mind: a pending re-check is withdrawn, the reason is cleared
  const row = (await prisma.aiFeedback.findUnique({ where }))!;
  await prisma.aiFeedback.update({
    where,
    data: {
      rating,
      source,
      reason: null,
      ...(row.recheckStatus === "requested" ? { recheckStatus: null } : {}),
    },
  });
  return true;
}

/** Stores the reason of a 👎. "wrong" files the Opus re-check request (once; a finished/running one is kept). */
export async function setReason(
  prisma: PrismaService,
  userId: string,
  jobId: string,
  reason: FbReason,
): Promise<"ok" | "dup" | "need_down"> {
  const where = { jobId_userId: { jobId, userId } };
  const cur = await prisma.aiFeedback.findUnique({ where });
  if (!cur || cur.rating !== "down") return "need_down";
  if (cur.reason === reason) return "dup";
  let recheck: Record<string, string | null> = {};
  if (reason === "wrong") {
    if (!cur.recheckStatus) recheck = { recheckStatus: "requested" };
  } else if (cur.recheckStatus === "requested") {
    recheck = { recheckStatus: null };
  }
  await prisma.aiFeedback.update({ where, data: { reason, ...recheck } });
  return "ok";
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
  const { user } = owned;
  const share: Button[][] = [[shareButton(user.id, handle)]];
  const ctx = { jobId: p.jobId, userId: user.id };
  if (p.action === "up") {
    const changed = await setRating(prisma, user.id, p.jobId, "up", "button");
    return { ...ctx, toast: changed ? FB_TEXT.thanksUp : FB_TEXT.dup, rows: share, changed };
  }
  if (p.action === "down") {
    const changed = await setRating(prisma, user.id, p.jobId, "down", "button");
    const cur = await prisma.aiFeedback.findUnique({
      where: { jobId_userId: { jobId: p.jobId, userId: user.id } },
    });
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

export interface ReactionInput {
  telegramId: string;
  chatId?: number;
  messageId: number;
  newReaction: unknown;
  oldReaction: unknown;
}

/** Message reaction -> feedback of the job whose result message it is. Unknown message / mixed sentiment => ignored. */
export async function applyReaction(
  prisma: PrismaService,
  r: ReactionInput,
): Promise<"ignored" | "recorded" | "duplicate"> {
  const rating = reactionSentiment(r.newReaction, r.oldReaction);
  if (!rating || !Number.isInteger(r.messageId)) return "ignored";
  const user = await prisma.user.findUnique({ where: { telegramId: r.telegramId } });
  if (!user) return "ignored";
  const jobs = await prisma.aiJob.findMany({
    where: {
      userId: user.id,
      kind: FEEDBACK_KIND,
      status: "done",
      meta: { contains: '"resultMsgId":' },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, meta: true },
  });
  const hit = jobs.find((j) => {
    try {
      const m = JSON.parse(j.meta ?? "{}");
      return (
        Number(m.resultMsgId) === r.messageId &&
        (r.chatId === undefined || m.chatId === undefined || Number(m.chatId) === r.chatId)
      );
    } catch {
      return false;
    }
  });
  if (!hit) return "ignored";
  return (await setRating(prisma, user.id, hit.id, rating, "reaction")) ? "recorded" : "duplicate";
}

// ───────────── admin quality metric ─────────────

export interface FeedbackRow {
  rating: string;
  reason: string | null;
  createdAt: Date | number;
}

export interface QualitySummary {
  days: number;
  total: number;
  up: number;
  down: number;
  /** up / (up + down); null when there is no feedback. */
  upShare: number | null;
  topReasons: { reason: string; count: number }[];
}

/** Pure aggregation (shared by the service and scripts/ai-recheck.mjs). */
export function summarizeFeedback(
  rows: FeedbackRow[],
  now: Date | number = Date.now(),
  days = 7,
): QualitySummary {
  const to = typeof now === "number" ? now : now.getTime();
  const from = to - days * 86_400_000;
  let up = 0;
  let down = 0;
  const reasons = new Map<string, number>();
  for (const r of rows) {
    const t = typeof r.createdAt === "number" ? r.createdAt : r.createdAt.getTime();
    if (t < from || t > to) continue;
    if (r.rating === "up") up++;
    else if (r.rating === "down") {
      down++;
      if (r.reason) reasons.set(r.reason, (reasons.get(r.reason) ?? 0) + 1);
    }
  }
  const topReasons = [...reasons.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
  return {
    days,
    total: up + down,
    up,
    down,
    upShare: up + down ? up / (up + down) : null,
    topReasons,
  };
}

export async function qualityMetrics(
  prisma: PrismaService,
  now = new Date(),
  days = 7,
): Promise<QualitySummary & { recheck: Record<string, number> }> {
  const from = new Date(now.getTime() - days * 86_400_000);
  const rows = await prisma.aiFeedback.findMany({
    where: { createdAt: { gte: from } },
    select: { rating: true, reason: true, createdAt: true },
  });
  const rc = await prisma.aiFeedback.groupBy({
    by: ["recheckStatus"],
    where: { recheckStatus: { not: null } },
    _count: { _all: true },
  });
  const recheck: Record<string, number> = {};
  for (const g of rc) recheck[String(g.recheckStatus)] = g._count._all;
  return { ...summarizeFeedback(rows, now, days), recheck };
}
