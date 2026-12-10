export function draftIdOf(jobId: string): number {
  return (parseInt(jobId.replace(/-/g, "").slice(0, 7), 16) || 1) + 1;
}

export type StopOutcome =
  | { kind: "stopped"; jobId: string; chatId: number; wasQueued: boolean }
  | { kind: "already_done" } // done / failed / awaiting / lost the race: no-op
  | { kind: "not_owner" }
  | { kind: "not_found" };

export interface StopQuery {
  /** Telegram id of the presser (callback `from.id`) or of the private chat (stopped_message_generation `chat.id`). */
  telegramId: string;
  jobId?: string;
  draftId?: number;
}

/** Statuses a stop can end. */
export const STOP_ACTIVE = ["queued", "running"];

export interface StopJob {
  id: string;
  userId: string;
  status: string;
}

/** Persistence of the stop button. Prisma adapter: infrastructure/stop-store.ts. */
export interface StopStore {
  userIdOf(telegramId: string): Promise<string | null>;
  jobOf(jobId: string): Promise<StopJob | null>;
  /** The user's jobs that a stop can end (queued or running). */
  activeJobsOf(userId: string): Promise<StopJob[]>;
  /** Fails the job as stopped by the user, only while it is still active and owned; returns how many rows changed. */
  stopActive(jobId: string, userId: string, now: Date): Promise<number>;
}

/** The in-memory registry of requested stops (StopRegistry in ai-stop.ts). */
export interface StopRequests {
  request(jobId: string, atMs: number): void;
}

/** Idempotent: a second stop (or a stop after completion) never changes anything. */
export async function stopJobWith(
  store: StopStore,
  registry: StopRequests,
  q: StopQuery,
  now = new Date(),
): Promise<StopOutcome> {
  const userId = await store.userIdOf(q.telegramId);
  if (!userId) return { kind: "not_found" };
  let job: StopJob | null = null;
  if (q.jobId) {
    job = await store.jobOf(q.jobId);
    if (!job) return { kind: "not_found" };
    if (job.userId !== userId) return { kind: "not_owner" };
  } else if (typeof q.draftId === "number") {
    // only the owner's own active jobs are candidates: a draft id of someone else's job can never match
    const mine = await store.activeJobsOf(userId);
    job = mine.find((j) => draftIdOf(j.id) === q.draftId) ?? null;
    if (!job) return { kind: "not_found" };
  } else {
    return { kind: "not_found" };
  }
  if (!STOP_ACTIVE.includes(job.status)) return { kind: "already_done" };
  const r = await store.stopActive(job.id, userId, now);
  if (r !== 1) return { kind: "already_done" };
  registry.request(job.id, now.getTime());
  return {
    kind: "stopped",
    jobId: job.id,
    chatId: Number(q.telegramId),
    wasQueued: job.status === "queued",
  };
}
