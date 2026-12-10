import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { logger } from "../common/logger";
import {
  decideQuota,
  tashkentDayStart,
  tashkentMonthKey,
  tashkentMonthStart,
  tashkentWeekStart,
  type DenyReason,
  type Plan,
  type QuotaDecision,
  type QuotaIntent,
  dailyLimitFor,
} from "./domain/quota";
import { proPlanOf } from "./ai-pro"; // [workstream P]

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
const intentOfKind = (k: AiKind): QuotaIntent =>
  k === "explain" || k === "practice" ? "explain" : k === "create" ? "create" : "solve";

export type EnqueueResult =
  | { ok: true; jobId: string; free: boolean; remainingFree: number; plan?: "pro"; bonus?: true } // plan is present ONLY for Pro (absent = free: keeps the free-tier result shape unchanged)
  | { ok: false; reason: DenyReason; plan?: "pro" };

/**
 * [workstream P] Referral/bonus attempts seam. The referral workstream provides `bonusAvailable(prisma, userId, now)` and
 * `consumeBonus(tx, userId, now)` in ai-referral.ts; wiring (one place, at bootstrap):
 *   queue.bonus = { available: bonusAvailable, consume: async (tx, u, n) => (await consumeBonus(tx, u, n)) !== false };
 * `consume` runs INSIDE the enqueue transaction and must return true only when one attempt was actually taken.
 * The default (NULL_BONUS) owns no attempts, so enqueue works without the referral code.
 */
export interface BonusProvider {
  available(db: Prisma.TransactionClient, userId: string, now: Date): Promise<number>;
  consume(tx: Prisma.TransactionClient, userId: string, now: Date): Promise<boolean>;
}
export const NULL_BONUS: BonusProvider = { available: async () => 0, consume: async () => false };

/** AI ishlar navbati: kvota tekshiruvi, xarajat hisobi, byudjet to'xtatgichi. Provayderni CHAQIRMAYDI. */
@Injectable()
export class AiQueueService {
  /** [workstream P] see BonusProvider. */
  bonus: BonusProvider = NULL_BONUS;

  constructor(private readonly prisma: PrismaService) {}

  async config() {
    return this.prisma.aiConfig.upsert({ where: { id: "singleton" }, create: {}, update: {} });
  }

  /** Today's usage of ONE intent (default solve): jobs of that kind only. [workstream P] plan-aware. */
  async usage(userId: string, now = new Date(), kind: AiKind = "image_solve") {
    const cfg = await this.config();
    const plan = await proPlanOf(this.prisma, userId, now);
    const usedToday = await this.prisma.aiJob.count({
      where: {
        userId,
        kind,
        status: { in: ["queued", "running", "awaiting", "done"] },
        createdAt: { gte: tashkentDayStart(now) },
      },
    });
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

  /** Kvota/byudjet ruxsat bergan bo'lsa ishni navbatga qo'yadi (bitta tranzaksiyada — poyga yo'q). */
  async enqueue(
    userId: string,
    kind: AiKind,
    meta?: Record<string, unknown>,
    now = new Date(),
    opts: { unlimited?: boolean; plan?: Plan } = {},
  ): Promise<EnqueueResult> {
    let alertMonth: string | null = null;
    const res = await this.prisma.$transaction(async (tx): Promise<EnqueueResult> => {
      const cfg = await tx.aiConfig.upsert({ where: { id: "singleton" }, create: {}, update: {} });
      const plan: Plan = opts.plan ?? (await proPlanOf(tx, userId, now));
      const intent = intentOfKind(kind);
      const [usedToday, inFlight, spent] = await Promise.all([
        // [workstream E] the daily count is per intent (= job kind): explain/create never eat the solve limit
        tx.aiJob.count({
          where: {
            userId,
            kind,
            status: { in: ["queued", "running", "awaiting", "done"] },
            createdAt: { gte: tashkentDayStart(now) },
          },
        }),
        tx.aiJob.count({ where: { status: { in: ["queued", "running"] } } }),
        tx.aiJob.aggregate({
          _sum: { costUsd: true },
          where: {
            status: { in: ["done", "failed"] },
            createdAt: { gte: tashkentMonthStart(now) },
          },
        }),
      ]);
      // [workstream P] Pro weekly solve cap (Mon-Sun Tashkent) counts the same job kind as the daily solve limit
      const usedThisWeek =
        plan === "pro" && intent === "solve" && !opts.unlimited
          ? await tx.aiJob.count({
              where: {
                userId,
                kind,
                status: { in: ["queued", "running", "awaiting", "done"] },
                createdAt: { gte: tashkentWeekStart(now) },
              },
            })
          : 0;
      // [workstream P] bonus attempts: looked up only for the free plan once the daily free limit is used up
      let bonusAttempts = 0;
      if (
        plan === "free" &&
        !opts.unlimited &&
        usedToday >= dailyLimitFor({ intent, dailyFreeLimit: cfg.dailyFreeLimit, plan })
      ) {
        bonusAttempts = Math.max(0, Number(await this.bonus.available(tx, userId, now)) || 0);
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
        spentMonthUsd: spent._sum.costUsd ?? 0,
        inFlight,
        estCostUsd: cfg.estCostUsd,
      });
      if (!d.allow) {
        const key = tashkentMonthKey(now);
        if (d.reason === "budget" && cfg.budgetAlertMonth !== key) {
          await tx.aiConfig.update({ where: { id: "singleton" }, data: { budgetAlertMonth: key } });
          alertMonth = key;
        }
        return { ok: false, reason: d.reason, ...(plan === "pro" ? { plan } : {}) };
      }
      let jobMeta = meta;
      if (d.bonus) {
        // consumed in the SAME transaction as the job insert: both happen or neither (job meta.bonus lets a refund give it back)
        if (!(await this.bonus.consume(tx, userId, now)))
          return { ok: false, reason: "daily_limit" };
        jobMeta = { ...(meta ?? {}), bonus: true };
      }
      const job = await tx.aiJob.create({
        data: {
          userId,
          kind,
          meta: jobMeta ? JSON.stringify(jobMeta) : null,
          createdAt: now,
          priority: plan === "pro" ? 1 : 0,
        },
      });
      return {
        ok: true,
        jobId: job.id,
        free: d.free,
        remainingFree: d.remainingFree,
        ...(plan === "pro" ? { plan } : {}),
        ...(d.bonus ? { bonus: true as const } : {}),
      };
    });
    if (alertMonth) {
      await this.alertAdmins(
        `🚨 AI byudjeti tugadi (${alertMonth}): xizmat avtomatik to'xtatildi. Admin panelda byudjetni oshiring yoki keyingi oyni kuting.`,
      );
    }
    return res;
  }

  /** "Batafsil" gate: only enabled + monthly budget (no daily quota: the button never creates a job). */
  async extraAllowed(now = new Date()): Promise<"ok" | "disabled" | "budget"> {
    const cfg = await this.config();
    const [inFlight, spent] = await Promise.all([
      this.prisma.aiJob.count({ where: { status: { in: ["queued", "running"] } } }),
      this.prisma.aiJob.aggregate({
        _sum: { costUsd: true },
        where: { status: { in: ["done", "failed"] }, createdAt: { gte: tashkentMonthStart(now) } },
      }),
    ]);
    const d = decideQuota({
      enabled: cfg.enabled,
      dailyFreeLimit: 1,
      usedToday: 0,
      monthlyBudgetUsd: cfg.monthlyBudgetUsd,
      spentMonthUsd: spent._sum.costUsd ?? 0,
      inFlight,
      estCostUsd: cfg.estCostUsd,
    });
    return d.allow ? "ok" : d.reason === "budget" ? "budget" : "disabled";
  }

  async start(jobId: string): Promise<void> {
    await this.prisma.aiJob.updateMany({
      where: { id: jobId, status: "queued" },
      data: { status: "running" },
    });
  }

  /** Xarajat haqiqiy qiymat bilan yoziladi. */
  async complete(jobId: string, costUsd: number, extra?: Record<string, unknown>): Promise<void> {
    const data: { status: string; costUsd: number; finishedAt: Date; meta?: string } = {
      status: "done",
      costUsd: Math.max(0, costUsd),
      finishedAt: new Date(),
    };
    if (extra) {
      // kuzatuv uchun qisqa natija belgilari (final_answer, verified) mavjud meta'ga qo'shiladi
      const cur = await this.prisma.aiJob.findUnique({
        where: { id: jobId },
        select: { meta: true },
      });
      let meta: Record<string, unknown> = {};
      try {
        meta = cur?.meta ? JSON.parse(cur.meta) : {};
      } catch {}
      data.meta = JSON.stringify({ ...meta, ...extra });
    }
    await this.prisma.aiJob.update({ where: { id: jobId }, data });
  }

  /** Xato bo'lsa ish kvotadan CHIQARILADI (failed hisoblanmaydi), lekin sarflangan xarajat byudjetga yoziladi. */
  async fail(jobId: string, error: string, costUsd = 0): Promise<void> {
    await this.prisma.aiJob.update({
      where: { id: jobId },
      data: {
        status: "failed",
        error: error.slice(0, 300),
        costUsd: Math.max(0, costUsd),
        finishedAt: new Date(),
      },
    });
  }

  /** Osilib qolgan ishlarni yopadi (server qayta ishga tushganda; kvota qaytadi). */
  async recoverStuck(olderThanMs = 15 * 60_000, now = new Date()): Promise<number> {
    const r = await this.prisma.aiJob.updateMany({
      where: {
        status: { in: ["queued", "running"] },
        createdAt: { lt: new Date(now.getTime() - olderThanMs) },
      },
      data: { status: "failed", error: "stuck_recovered", finishedAt: now },
    });
    return r.count;
  }

  async alertAdmins(text: string): Promise<void> {
    const token = process.env.BOT_TOKEN;
    const ids = (process.env.ROOT_TELEGRAM_IDS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!token || !ids.length) return;
    for (const id of ids) {
      try {
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: id, text }),
          signal: AbortSignal.timeout(10_000),
        });
      } catch (e) {
        logger.warn("ai_alert_failed", { message: (e as Error).name });
      }
    }
  }
}
