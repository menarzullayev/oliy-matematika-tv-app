/**
 * [workstream U] "To'xtatish" (decision 10a): stop a queued/running AI job.
 *
 * Two entry points, one outcome:
 *  - inline button `stop:<job uuid>` under the "accepted" reply (callback_query);
 *  - the Bot API 10.3 draft stop button (`sendMessageDraft.can_stop`) -> `Update.stopped_message_generation`
 *    {chat, message_thread_id?, draft_id}. REQUIRES "stopped_message_generation" in the allowed_updates list of
 *    setWebhook / getUpdates (api/scripts/telegram-webhook.mjs ALLOWED_UPDATES: owned by the security workstream).
 *
 * Outcome: job -> failed ("stopped_by_user"); failed jobs are not counted by the daily quota, so the attempt is REFUNDED.
 * The python child of a running job is killed. Races: stop after done = no-op; another user's stop is rejected.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaService } from "../prisma/prisma.service";
import { btn } from "./infrastructure/ui";

export const STOP_PREFIX = "stop:";
export const stopData = (jobId: string): string => `${STOP_PREFIX}${jobId}`;

/** callback_data -> job id (strict uuid) or null. */
export function parseStopData(data: string): string | null {
  const m = /^stop:([0-9a-f-]{36})$/.exec(String(data));
  return m ? m[1] : null;
}

export const STOP_TEXT = {
  button: "⛔ To'xtatish",
  stopped: "⛔ To'xtatildi, urinish qaytarildi.",
  toastStopped: "To'xtatildi, urinish qaytarildi",
  alreadyDone: "Bu ish allaqachon tugagan.",
  gone: "Bu ish topilmadi yoki eskirgan.",
  notYours: "Bu tugma sizga tegishli emas.",
};

/** Red "To'xtatish" button (decision 10c: danger for cancel/stop). */
export const stopButton = (jobId: string) => btn(STOP_TEXT.button, stopData(jobId), "danger");
export const stopKeyboard = (jobId: string) => ({ inline_keyboard: [[stopButton(jobId)]] });

/** Draft id of a job: stable, non-zero, shared by startProgress and the stop update lookup. */
export function draftIdOf(jobId: string): number {
  return (parseInt(jobId.replace(/-/g, "").slice(0, 7), 16) || 1) + 1;
}

/** `sendMessageDraft.can_stop` is on unless AI_DRAFT_CAN_STOP=0 (flip it off if allowed_updates lacks stopped_message_generation). */
export const draftCanStop = (env: Record<string, string | undefined> = process.env): boolean =>
  env.AI_DRAFT_CAN_STOP !== "0";

// ───────────── per-job runtime context (stop + topic thread) ─────────────

export interface JobCtx {
  jobId: string;
  userId?: string;
  chatId?: number;
  subject?: string;
  /** Topic resolution runs in the background (overlaps with the solve); the first result send awaits it. */
  ready?: Promise<void>;
  /** Private-chat topic to deliver into; cleared when Telegram says the thread is gone (plain-chat fallback). */
  threadId?: number;
  onThreadGone?: () => void;
}
/** Set by AiSolveService.process around a job: execPython attaches the child here, tgCall reads the thread. */
export const jobContext = new AsyncLocalStorage<JobCtx>();

/** Tracks stop requests and the killers of running python children. */
export class StopRegistry {
  private killers = new Map<string, Set<() => void>>();
  private stopped = new Map<string, number>();

  /** Marks the job stopped and kills every attached child. Entries older than 1 h are pruned (never-processed jobs). */
  request(jobId: string, now = Date.now()): void {
    for (const [id, at] of this.stopped) if (now - at > 3_600_000) this.stopped.delete(id);
    this.stopped.set(jobId, now);
    for (const kill of [...(this.killers.get(jobId) ?? [])]) {
      try {
        kill();
      } catch {}
    }
  }

  /** Attach a killer; if the stop already came, it fires immediately. Returns the detach function. */
  attach(jobId: string, kill: () => void): () => void {
    if (this.stopped.has(jobId)) {
      try {
        kill();
      } catch {}
      return () => {};
    }
    const set = this.killers.get(jobId) ?? new Set();
    set.add(kill);
    this.killers.set(jobId, set);
    return () => {
      set.delete(kill);
      if (!set.size) this.killers.delete(jobId);
    };
  }

  isStopped(jobId: string): boolean {
    return this.stopped.has(jobId);
  }

  clear(jobId: string): void {
    this.stopped.delete(jobId);
    this.killers.delete(jobId);
  }
}

/** Remembers the "accepted" message of a job so its stop button can be removed when the job ends. Bounded. */
export class AckTracker {
  private m = new Map<string, { chatId: number; messageId: number }>();
  constructor(private readonly max = 2000) {}
  set(jobId: string, chatId: number, messageId: number): void {
    if (this.m.size >= this.max) this.m.delete(this.m.keys().next().value!);
    this.m.set(jobId, { chatId, messageId });
  }
  take(jobId: string): { chatId: number; messageId: number } | undefined {
    const v = this.m.get(jobId);
    this.m.delete(jobId);
    return v;
  }
}

const OUTBOUND = /^(send|edit)/; // sendMessage/sendRich/sendDocument/sendText/sendDraft/sendChoice...
/**
 * Wraps the service for the explain/create runners: once the job is stopped, nothing more is sent to the user and the
 * queue cannot flip the (already failed, refunded) job back to done/failed-with-cost.
 */
export function guardHost<T extends object>(host: T, isStopped: () => boolean): T {
  const guardedQueue = (q: object) =>
    new Proxy(q, {
      get(t, k) {
        const v = (t as any)[k];
        if (typeof v !== "function") return v;
        if (k === "complete" || k === "fail")
          return async (...a: unknown[]) => (isStopped() ? undefined : v.apply(t, a));
        return v.bind(t);
      },
    });
  return new Proxy(host, {
    get(t, k) {
      const v = (t as any)[k];
      if (k === "queue" && v && typeof v === "object") return guardedQueue(v);
      if (typeof v !== "function") return v;
      if (typeof k === "string" && OUTBOUND.test(k))
        return async (...a: unknown[]) => (isStopped() ? undefined : v.apply(t, a));
      return v.bind(t);
    },
  });
}

// ───────────── the stop decision (DB) ─────────────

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

const ACTIVE = ["queued", "running"];

/** Idempotent: a second stop (or a stop after completion) never changes anything. */
export async function stopJob(
  prisma: PrismaService,
  registry: StopRegistry,
  q: StopQuery,
  now = new Date(),
): Promise<StopOutcome> {
  const user = await prisma.user.findUnique({ where: { telegramId: q.telegramId } });
  if (!user) return { kind: "not_found" };
  let job: { id: string; userId: string; status: string } | null = null;
  if (q.jobId) {
    job = await prisma.aiJob.findUnique({
      where: { id: q.jobId },
      select: { id: true, userId: true, status: true },
    });
    if (!job) return { kind: "not_found" };
    if (job.userId !== user.id) return { kind: "not_owner" };
  } else if (typeof q.draftId === "number") {
    // only the owner's own active jobs are candidates: a draft id of someone else's job can never match
    const mine = await prisma.aiJob.findMany({
      where: { userId: user.id, status: { in: ACTIVE } },
      select: { id: true, userId: true, status: true },
    });
    job = mine.find((j) => draftIdOf(j.id) === q.draftId) ?? null;
    if (!job) return { kind: "not_found" };
  } else {
    return { kind: "not_found" };
  }
  if (!ACTIVE.includes(job.status)) return { kind: "already_done" };
  const r = await prisma.aiJob.updateMany({
    where: { id: job.id, userId: user.id, status: { in: ACTIVE } },
    data: { status: "failed", error: "stopped_by_user", finishedAt: now },
  });
  if (r.count !== 1) return { kind: "already_done" };
  registry.request(job.id, now.getTime());
  return {
    kind: "stopped",
    jobId: job.id,
    chatId: Number(q.telegramId),
    wasQueued: job.status === "queued",
  };
}
