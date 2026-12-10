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
