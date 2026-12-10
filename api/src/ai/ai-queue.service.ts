import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { logger } from "../common/logger";
import {
  completeJob,
  enqueueJob,
  extraAllowedOf,
  failJob,
  recoverStuckJobs,
  usageOf,
  type AiKind,
  type AiQueueConfig,
  type EnqueueResult,
} from "./application/queue";
import { NULL_BONUS, PrismaJobStore, type BonusProvider } from "./infrastructure/job-store";
import type { Plan } from "./domain/quota";

export type { AiKind, EnqueueResult } from "./application/queue";
export { NULL_BONUS, type BonusProvider } from "./infrastructure/job-store";

/** AI ishlar navbati: kvota tekshiruvi, xarajat hisobi, byudjet to'xtatgichi. Provayderni CHAQIRMAYDI. */
@Injectable()
export class AiQueueService {
  /** [workstream P] see BonusProvider. */
  bonus: BonusProvider = NULL_BONUS;

  private readonly store: PrismaJobStore;

  constructor(prisma: PrismaService) {
    this.store = new PrismaJobStore(prisma, prisma, () => this.bonus);
  }

  async config(): Promise<AiQueueConfig> {
    return this.store.upsertConfig();
  }

  /** Today's usage of ONE intent (default solve): jobs of that kind only. [workstream P] plan-aware. */
  async usage(userId: string, now = new Date(), kind: AiKind = "image_solve") {
    return usageOf(this.store, userId, now, kind);
  }

  /** Kvota/byudjet ruxsat bergan bo'lsa ishni navbatga qo'yadi (bitta tranzaksiyada — poyga yo'q). */
  async enqueue(
    userId: string,
    kind: AiKind,
    meta?: Record<string, unknown>,
    now = new Date(),
    opts: { unlimited?: boolean; plan?: Plan } = {},
  ): Promise<EnqueueResult> {
    const { result, alertMonth } = await enqueueJob(this.store, { userId, kind, meta, now, opts });
    if (alertMonth) {
      await this.alertAdmins(
        `🚨 AI byudjeti tugadi (${alertMonth}): xizmat avtomatik to'xtatildi. Admin panelda byudjetni oshiring yoki keyingi oyni kuting.`,
      );
    }
    return result;
  }

  /** "Batafsil" gate: only enabled + monthly budget (no daily quota: the button never creates a job). */
  async extraAllowed(now = new Date()): Promise<"ok" | "disabled" | "budget"> {
    return extraAllowedOf(this.store, now);
  }

  async start(jobId: string): Promise<void> {
    await this.store.markRunning(jobId);
  }

  /** Xarajat haqiqiy qiymat bilan yoziladi. */
  async complete(jobId: string, costUsd: number, extra?: Record<string, unknown>): Promise<void> {
    await completeJob(this.store, jobId, costUsd, extra);
  }

  /** Xato bo'lsa ish kvotadan CHIQARILADI (failed hisoblanmaydi), lekin sarflangan xarajat byudjetga yoziladi. */
  async fail(jobId: string, error: string, costUsd = 0): Promise<void> {
    await failJob(this.store, jobId, error, costUsd);
  }

  /** Osilib qolgan ishlarni yopadi (server qayta ishga tushganda; kvota qaytadi). */
  async recoverStuck(olderThanMs = 15 * 60_000, now = new Date()): Promise<number> {
    return recoverStuckJobs(this.store, olderThanMs, now);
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
