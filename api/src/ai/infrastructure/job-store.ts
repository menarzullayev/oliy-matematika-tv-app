import type { Prisma } from "@prisma/client";
import type { PrismaService } from "../../prisma/prisma.service";
import { proPlanOf } from "../ai-pro"; // [workstream P]
import type { AiJobStore, AiKind, AiQueueConfig, JobUpdate } from "../application/queue";
import type { Plan } from "../domain/quota";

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

/** Statuses that count against the daily and weekly limits. */
const ACTIVE_STATUSES = ["queued", "running", "awaiting", "done"];

/** Prisma implementation of the queue store. `db` is the root client, or the transaction client inside `transaction`. */
export class PrismaJobStore implements AiJobStore {
  constructor(
    private readonly root: PrismaService,
    private readonly db: Prisma.TransactionClient,
    private readonly bonusOf: () => BonusProvider,
  ) {}

  transaction<T>(fn: (tx: AiJobStore) => Promise<T>): Promise<T> {
    return this.root.$transaction((tx) => fn(new PrismaJobStore(this.root, tx, this.bonusOf)));
  }

  async upsertConfig(): Promise<AiQueueConfig> {
    return this.db.aiConfig.upsert({ where: { id: "singleton" }, create: {}, update: {} });
  }

  async setBudgetAlertMonth(month: string): Promise<void> {
    await this.db.aiConfig.update({
      where: { id: "singleton" },
      data: { budgetAlertMonth: month },
    });
  }

  async plan(userId: string, now: Date): Promise<Plan> {
    return proPlanOf(this.db, userId, now);
  }

  async countKindSince(userId: string, kind: AiKind, since: Date): Promise<number> {
    return this.db.aiJob.count({
      where: { userId, kind, status: { in: ACTIVE_STATUSES }, createdAt: { gte: since } },
    });
  }

  async countInFlight(): Promise<number> {
    return this.db.aiJob.count({ where: { status: { in: ["queued", "running"] } } });
  }

  async spentSince(since: Date): Promise<number> {
    const r = await this.db.aiJob.aggregate({
      _sum: { costUsd: true },
      where: { status: { in: ["done", "failed"] }, createdAt: { gte: since } },
    });
    return r._sum.costUsd ?? 0;
  }

  async bonusAvailable(userId: string, now: Date): Promise<number> {
    return this.bonusOf().available(this.db, userId, now);
  }

  async bonusConsume(userId: string, now: Date): Promise<boolean> {
    return this.bonusOf().consume(this.db, userId, now);
  }

  async createJob(input: {
    userId: string;
    kind: AiKind;
    meta: string | null;
    createdAt: Date;
    priority: number;
  }): Promise<string> {
    const job = await this.db.aiJob.create({
      data: {
        userId: input.userId,
        kind: input.kind,
        meta: input.meta,
        createdAt: input.createdAt,
        priority: input.priority,
      },
    });
    return job.id;
  }

  async markRunning(jobId: string): Promise<void> {
    await this.db.aiJob.updateMany({
      where: { id: jobId, status: "queued" },
      data: { status: "running" },
    });
  }

  async updateJob(jobId: string, data: JobUpdate): Promise<void> {
    await this.db.aiJob.update({ where: { id: jobId }, data });
  }

  async readJobMeta(jobId: string): Promise<string | null> {
    const cur = await this.db.aiJob.findUnique({ where: { id: jobId }, select: { meta: true } });
    return cur?.meta ?? null;
  }

  async failStuck(cutoff: Date, now: Date): Promise<number> {
    const r = await this.db.aiJob.updateMany({
      where: { status: { in: ["queued", "running"] }, createdAt: { lt: cutoff } },
      data: { status: "failed", error: "stuck_recovered", finishedAt: now },
    });
    return r.count;
  }
}
