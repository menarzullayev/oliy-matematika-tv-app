import type { Prisma } from "@prisma/client";
import type { BonusStore } from "../application/referral";

/** Prisma implementation of the bonus store; `db` is the root client or the transaction client. */
export class PrismaBonusStore implements BonusStore {
  constructor(private readonly db: Prisma.TransactionClient) {}

  async remainingOf(userId: string, now: Date): Promise<number> {
    const a = await this.db.aiBonusAttempt.aggregate({
      _sum: { remaining: true },
      where: { userId, remaining: { gt: 0 }, expiresAt: { gt: now } },
    });
    return a._sum.remaining ?? 0;
  }

  async firstLive(userId: string, now: Date): Promise<string | null> {
    const row = await this.db.aiBonusAttempt.findFirst({
      where: { userId, remaining: { gt: 0 }, expiresAt: { gt: now } },
      orderBy: { expiresAt: "asc" },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  async takeOne(bonusId: string): Promise<number> {
    const r = await this.db.aiBonusAttempt.updateMany({
      where: { id: bonusId, remaining: { gt: 0 } },
      data: { remaining: { decrement: 1 } },
    });
    return r.count;
  }

  async rowOf(bonusId: string): Promise<{ amount: number; remaining: number } | null> {
    return this.db.aiBonusAttempt.findUnique({
      where: { id: bonusId },
      select: { amount: true, remaining: true },
    });
  }

  async giveBack(bonusId: string, expectedRemaining: number): Promise<number> {
    const r = await this.db.aiBonusAttempt.updateMany({
      where: { id: bonusId, remaining: expectedRemaining },
      data: { remaining: { increment: 1 } },
    });
    return r.count;
  }
}
