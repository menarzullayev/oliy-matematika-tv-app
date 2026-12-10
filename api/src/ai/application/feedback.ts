export type FbRating = "up" | "down";
export type FbReason = "wrong" | "confusing" | "format" | "other";

/** One feedback row as the rating and reason rules read it. */
export interface FeedbackRecord {
  rating: string;
  reason?: string | null;
  recheckStatus?: string | null;
}

/** Fields a rating or reason change may write. */
export interface FeedbackUpdate {
  rating?: FbRating;
  source?: "button" | "reaction";
  reason?: string | null;
  recheckStatus?: string | null;
}

/** Persistence of the per-user feedback row of one job. Prisma adapter: infrastructure/feedback-store.ts. */
export interface FeedbackStore {
  find(jobId: string, userId: string): Promise<FeedbackRecord | null>;
  /** May throw when a concurrent request inserted the same row first. */
  create(
    jobId: string,
    userId: string,
    rating: FbRating,
    source: "button" | "reaction",
  ): Promise<void>;
  update(jobId: string, userId: string, data: FeedbackUpdate): Promise<void>;
  /** Owner id of a finished image job, or null when the user or the job is not theirs / not done. */
  doneJobOwnedBy(telegramId: string, jobId: string): Promise<string | null>;
  userIdOf(telegramId: string): Promise<string | null>;
  /** Finished jobs of the user whose stored meta carries a result message id, newest first, at most 200. */
  reactionCandidates(userId: string): Promise<{ id: string; meta: string | null }[]>;
  /** Ratings created at or after `from`. */
  ratingsSince(from: Date): Promise<{ rating: string; reason: string | null; createdAt: Date }[]>;
  /** Counts of the re-check states present. */
  recheckCounts(): Promise<Record<string, number>>;
}

/** Applies a rating (create / switch / no-op). Never throws on a concurrent insert. */
export async function setRatingWith(
  store: FeedbackStore,
  userId: string,
  jobId: string,
  rating: FbRating,
  source: "button" | "reaction",
): Promise<boolean> {
  const cur = await store.find(jobId, userId);
  if (cur?.rating === rating) return false;
  if (!cur) {
    try {
      await store.create(jobId, userId, rating, source);
      return true;
    } catch {
      const again = await store.find(jobId, userId);
      if (again?.rating === rating) return false;
      if (!again) throw new Error("feedback_insert_failed");
    }
  }
  // switch of mind: a pending re-check is withdrawn, the reason is cleared
  const row = (await store.find(jobId, userId))!;
  await store.update(jobId, userId, {
    rating,
    source,
    reason: null,
    ...(row.recheckStatus === "requested" ? { recheckStatus: null } : {}),
  });
  return true;
}

/** Stores the reason of a 👎. "wrong" files the Opus re-check request (once; a finished/running one is kept). */
export async function setReasonWith(
  store: FeedbackStore,
  userId: string,
  jobId: string,
  reason: FbReason,
): Promise<"ok" | "dup" | "need_down"> {
  const cur = await store.find(jobId, userId);
  if (!cur || cur.rating !== "down") return "need_down";
  if (cur.reason === reason) return "dup";
  let recheck: Record<string, string | null> = {};
  if (reason === "wrong") {
    if (!cur.recheckStatus) recheck = { recheckStatus: "requested" };
  } else if (cur.recheckStatus === "requested") {
    recheck = { recheckStatus: null };
  }
  await store.update(jobId, userId, { reason, ...recheck });
  return "ok";
}

const POSITIVE = new Set(["❤", "👍", "🔥"]);
const NEGATIVE = new Set(["👎", "💩"]);
const normEmoji = (e: unknown): string => String(e ?? "").replace(/️/g, "");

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

export interface ReactionInput {
  telegramId: string;
  chatId?: number;
  messageId: number;
  newReaction: unknown;
  oldReaction: unknown;
}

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

export async function applyReactionWith(
  store: FeedbackStore,
  r: ReactionInput,
): Promise<"ignored" | "recorded" | "duplicate"> {
  const rating = reactionSentiment(r.newReaction, r.oldReaction);
  if (!rating || !Number.isInteger(r.messageId)) return "ignored";
  const userId = await store.userIdOf(r.telegramId);
  if (!userId) return "ignored";
  const jobs = await store.reactionCandidates(userId);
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
  return (await setRatingWith(store, userId, hit.id, rating, "reaction"))
    ? "recorded"
    : "duplicate";
}

export async function qualityMetricsWith(
  store: FeedbackStore,
  now = new Date(),
  days = 7,
): Promise<QualitySummary & { recheck: Record<string, number> }> {
  const from = new Date(now.getTime() - days * 86_400_000);
  const rows = await store.ratingsSince(from);
  const recheck = await store.recheckCounts();
  return { ...summarizeFeedback(rows, now, days), recheck };
}
