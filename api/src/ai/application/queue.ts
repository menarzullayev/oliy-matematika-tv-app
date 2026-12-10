import {
  dailyLimitFor,
  decideQuota,
  tashkentDayStart,
  tashkentMonthKey,
  tashkentMonthStart,
  tashkentWeekStart,
  type DenyReason,
  type Plan,
  type QuotaDecision,
  type QuotaIntent,
} from "../domain/quota";

export type AiKind =
  | "image_solve"
  | "explain"
  | "create"
  | "router"
  | "psycho"
  | "material"
  | "smm"
  | "tool"
  | "practice"
  | "daily"; // "practice": [workstream G]; "daily": [workstream K] system job (channel post), booked to the monthly budget

/** [workstream E] intent charged by a job kind (anything else is charged as solve, the original single limit). */
export const intentOfKind = (k: AiKind): QuotaIntent =>
  k === "explain" || k === "practice" ? "explain" : k === "create" ? "create" : "solve";

export type EnqueueResult =
  | { ok: true; jobId: string; free: boolean; remainingFree: number; plan?: "pro"; bonus?: true } // plan is present ONLY for Pro (absent = free: keeps the free-tier result shape unchanged)
  | { ok: false; reason: DenyReason; plan?: "pro" };

/** The singleton ai_config row, as the queue reads it. */
export interface AiQueueConfig {
  enabled: boolean;
  dailyFreeLimit: number;
  monthlyBudgetUsd: number;
  estCostUsd: number;
  budgetAlertMonth: string | null;
  provider: string;
}

export interface JobUpdate {
  status?: string;
  costUsd?: number;
  finishedAt?: Date;
  error?: string;
  meta?: string;
}

/**
 * Persistence the queue needs. The Prisma adapter lives in infrastructure/job-store.ts; a transaction is
 * `transaction(fn)`, and `fn` receives a store bound to that transaction (every call inside it is atomic with the rest).
 */
export interface AiJobStore {
  transaction<T>(fn: (tx: AiJobStore) => Promise<T>): Promise<T>;
  upsertConfig(): Promise<AiQueueConfig>;
  setBudgetAlertMonth(month: string): Promise<void>;
  plan(userId: string, now: Date): Promise<Plan>;
  /** Jobs of one kind for the user that count against a limit (queued, running, awaiting, done) since `since`. */
  countKindSince(userId: string, kind: AiKind, since: Date): Promise<number>;
  /** All queued and running jobs, every user. */
  countInFlight(): Promise<number>;
  /** Cost of done and failed jobs created since `since`. */
  spentSince(since: Date): Promise<number>;
  bonusAvailable(userId: string, now: Date): Promise<number>;
  /** True only when one bonus attempt was actually taken. */
  bonusConsume(userId: string, now: Date): Promise<boolean>;
  createJob(input: {
    userId: string;
    kind: AiKind;
    meta: string | null;
    createdAt: Date;
    priority: number;
  }): Promise<string>;
  markRunning(jobId: string): Promise<void>;
  updateJob(jobId: string, data: JobUpdate): Promise<void>;
  /** The stored meta JSON of a job, or null when the job has none (or does not exist). */
  readJobMeta(jobId: string): Promise<string | null>;
  /** Fails queued/running jobs created before `cutoff`; returns how many. */
  failStuck(cutoff: Date, now: Date): Promise<number>;
}

export async function usageOf(store: AiJobStore, userId: string, now: Date, kind: AiKind) {
  const cfg = await store.upsertConfig();
  const plan = await store.plan(userId, now);
  const usedToday = await store.countKindSince(userId, kind, tashkentDayStart(now));
  const limit = dailyLimitFor({
    intent: intentOfKind(kind),
    dailyFreeLimit: cfg.dailyFreeLimit,
    plan,
  });
  return {
    usedToday,
    dailyFreeLimit: limit,
    remainingFree: Math.max(0, limit - usedToday),
    enabled: cfg.enabled,
    plan,
  };
}

export interface EnqueueInput {
  userId: string;
  kind: AiKind;
  meta?: Record<string, unknown>;
  now: Date;
  opts: { unlimited?: boolean; plan?: Plan };
}

/** Quota and budget check, then the job insert, in one transaction. `alertMonth` is set when the budget alert must go out. */
export async function enqueueJob(
  store: AiJobStore,
  { userId, kind, meta, now, opts }: EnqueueInput,
): Promise<{ result: EnqueueResult; alertMonth: string | null }> {
  let alertMonth: string | null = null;
  const result = await store.transaction(async (tx): Promise<EnqueueResult> => {
    const cfg = await tx.upsertConfig();
    const plan: Plan = opts.plan ?? (await tx.plan(userId, now));
    const intent = intentOfKind(kind);
    const [usedToday, inFlight, spent] = await Promise.all([
      // [workstream E] the daily count is per intent (= job kind): explain/create never eat the solve limit
      tx.countKindSince(userId, kind, tashkentDayStart(now)),
      tx.countInFlight(),
      tx.spentSince(tashkentMonthStart(now)),
    ]);
    // [workstream P] Pro weekly solve cap (Mon-Sun Tashkent) counts the same job kind as the daily solve limit
    const usedThisWeek =
      plan === "pro" && intent === "solve" && !opts.unlimited
        ? await tx.countKindSince(userId, kind, tashkentWeekStart(now))
        : 0;
    // [workstream P] bonus attempts: looked up only for the free plan once the daily free limit is used up
    let bonusAttempts = 0;
    if (
      plan === "free" &&
      !opts.unlimited &&
      usedToday >= dailyLimitFor({ intent, dailyFreeLimit: cfg.dailyFreeLimit, plan })
    ) {
      bonusAttempts = Math.max(0, Number(await tx.bonusAvailable(userId, now)) || 0);
    }
    const d: QuotaDecision = decideQuota({
      enabled: cfg.enabled,
      dailyFreeLimit: cfg.dailyFreeLimit,
      intent,
      plan,
      usedThisWeek,
      bonusAttempts,
      unlimited: opts.unlimited === true,
      usedToday,
      monthlyBudgetUsd: cfg.monthlyBudgetUsd,
      spentMonthUsd: spent,
      inFlight,
      estCostUsd: cfg.estCostUsd,
    });
    if (!d.allow) {
      const key = tashkentMonthKey(now);
      if (d.reason === "budget" && cfg.budgetAlertMonth !== key) {
        await tx.setBudgetAlertMonth(key);
        alertMonth = key;
      }
      return { ok: false, reason: d.reason, ...(plan === "pro" ? { plan } : {}) };
    }
    let jobMeta = meta;
    if (d.bonus) {
      // consumed in the SAME transaction as the job insert: both happen or neither (job meta.bonus lets a refund give it back)
      if (!(await tx.bonusConsume(userId, now))) return { ok: false, reason: "daily_limit" };
      jobMeta = { ...(meta ?? {}), bonus: true };
    }
    const jobId = await tx.createJob({
      userId,
      kind,
      meta: jobMeta ? JSON.stringify(jobMeta) : null,
      createdAt: now,
      priority: plan === "pro" ? 1 : 0,
    });
    return {
      ok: true,
      jobId,
      free: d.free,
      remainingFree: d.remainingFree,
      ...(plan === "pro" ? { plan } : {}),
      ...(d.bonus ? { bonus: true as const } : {}),
    };
  });
  return { result, alertMonth };
}

/** "Batafsil" gate: only enabled + monthly budget (no daily quota: the button never creates a job). */
export async function extraAllowedOf(
  store: AiJobStore,
  now: Date,
): Promise<"ok" | "disabled" | "budget"> {
  const cfg = await store.upsertConfig();
  const inFlight = await store.countInFlight();
  const spent = await store.spentSince(tashkentMonthStart(now));
  const d = decideQuota({
    enabled: cfg.enabled,
    dailyFreeLimit: 1,
    usedToday: 0,
    monthlyBudgetUsd: cfg.monthlyBudgetUsd,
    spentMonthUsd: spent,
    inFlight,
    estCostUsd: cfg.estCostUsd,
  });
  return d.allow ? "ok" : d.reason === "budget" ? "budget" : "disabled";
}

/** Cost is written with its real value; `extra` (final_answer, verified...) is merged into the existing meta. */
export async function completeJob(
  store: AiJobStore,
  jobId: string,
  costUsd: number,
  extra?: Record<string, unknown>,
): Promise<void> {
  const data: JobUpdate = { status: "done", costUsd: Math.max(0, costUsd), finishedAt: new Date() };
  if (extra) {
    // kuzatuv uchun qisqa natija belgilari (final_answer, verified) mavjud meta'ga qo'shiladi
    const raw = await store.readJobMeta(jobId);
    let meta: Record<string, unknown> = {};
    try {
      meta = raw ? JSON.parse(raw) : {};
    } catch {}
    data.meta = JSON.stringify({ ...meta, ...extra });
  }
  await store.updateJob(jobId, data);
}

/** A failed job leaves the quota (it is not counted as failed), but its spent cost still goes to the budget. */
export async function failJob(
  store: AiJobStore,
  jobId: string,
  error: string,
  costUsd = 0,
): Promise<void> {
  await store.updateJob(jobId, {
    status: "failed",
    error: error.slice(0, 300),
    costUsd: Math.max(0, costUsd),
    finishedAt: new Date(),
  });
}

export async function recoverStuckJobs(
  store: AiJobStore,
  olderThanMs: number,
  now: Date,
): Promise<number> {
  return store.failStuck(new Date(now.getTime() - olderThanMs), now);
}
