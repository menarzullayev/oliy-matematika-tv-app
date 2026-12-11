import type { Prisma } from "@prisma/client";
import type { PrismaService } from "../../prisma/prisma.service";
import { SRC_REFERRER, type ReferralStore } from "../application/referral";

/** Prisma implementation of the referral store. `root` opens transactions; `db` is the root or the transaction client. */
export class PrismaReferralStore implements ReferralStore {
  constructor(
    private readonly root: PrismaService,
    private readonly db: Prisma.TransactionClient,
  ) {}

  transaction<T>(fn: (tx: ReferralStore) => Promise<T>): Promise<T> {
    return this.root.$transaction((tx) => fn(new PrismaReferralStore(this.root, tx)));
  }

  async userByTelegram(telegramId: string): Promise<{ id: string } | null> {
    return this.db.user.findUnique({ where: { telegramId }, select: { id: true } });
  }

  async userById(
    id: string,
  ): Promise<{ id: string; telegramId: string; isBlocked: boolean } | null> {
    return this.db.user.findUnique({
      where: { id },
      select: { id: true, telegramId: true, isBlocked: true },
    });
  }

  async telegramOf(userId: string): Promise<string | null> {
    const u = await this.db.user.findUnique({
      where: { id: userId },
      select: { telegramId: true },
    });
    return u?.telegramId ?? null;
  }

  async boundReferral(refereeId: string, telegramId: string): Promise<{ id: string } | null> {
    return this.db.aiReferral.findFirst({
      where: { OR: [{ refereeId }, { refereeTelegramId: telegramId }] },
      select: { id: true },
    });
  }

  async solvedCount(userId: string): Promise<number> {
    return this.db.aiJob.count({ where: { userId, kind: "image_solve", status: "done" } });
  }

  async dailyBindCount(referrerId: string, since: Date): Promise<number> {
    return this.db.aiReferral.count({ where: { referrerId, boundAt: { gte: since } } });
  }

  async createReferral(
    referrerId: string,
    refereeId: string,
    telegramId: string,
    boundAt: Date,
  ): Promise<{ id: string }> {
    return this.db.aiReferral.create({
      data: { referrerId, refereeId, refereeTelegramId: telegramId, boundAt },
    });
  }

  async jobOf(jobId: string): Promise<{ userId: string; kind: string; status: string } | null> {
    return this.db.aiJob.findUnique({
      where: { id: jobId },
      select: { userId: true, kind: true, status: true },
    });
  }

  async referralOfReferee(
    refereeId: string,
  ): Promise<{ id: string; referrerId: string; refereeId: string; grantedAt: Date | null } | null> {
    return this.db.aiReferral.findUnique({ where: { refereeId } });
  }

  async claimGrant(referralId: string, now: Date): Promise<number> {
    const cas = await this.db.aiReferral.updateMany({
      where: { id: referralId, grantedAt: null },
      data: { grantedAt: now },
    });
    return cas.count;
  }

  async earnedSince(referrerId: string, since: Date): Promise<number> {
    const r = await this.db.aiBonusAttempt.aggregate({
      _sum: { amount: true },
      where: { userId: referrerId, source: SRC_REFERRER, createdAt: { gte: since } },
    });
    return r._sum.amount ?? 0;
  }

  async createBonus(data: {
    userId: string;
    source: string;
    referralId: string;
    amount: number;
    remaining: number;
    expiresAt: Date;
    createdAt: Date;
  }): Promise<void> {
    await this.db.aiBonusAttempt.create({ data });
  }
}
