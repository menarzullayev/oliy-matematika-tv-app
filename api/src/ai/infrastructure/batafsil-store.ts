import type { PrismaService } from "../../prisma/prisma.service";
import type { BatafsilJob, BatafsilStore } from "../application/batafsil-store";

/** Prisma implementation of the Batafsil store. */
export class PrismaBatafsilStore implements BatafsilStore {
  constructor(private readonly prisma: PrismaService) {}

  async userIdOf(telegramId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({ where: { telegramId } });
    return user?.id ?? null;
  }

  async ownedJob(jobId: string, userId: string): Promise<BatafsilJob | null> {
    return this.prisma.aiJob.findFirst({ where: { id: jobId, userId } });
  }

  async runningBfOf(userId: string): Promise<{ id: string; meta: string | null }[]> {
    return this.prisma.aiJob.findMany({
      where: { userId, meta: { contains: '"bfState":"running"' } },
      select: { id: true, meta: true },
    });
  }

  async doneBfSince(userId: string, since: Date): Promise<number> {
    return this.prisma.aiJob.count({
      where: { userId, createdAt: { gte: since }, meta: { contains: '"bfState":"done"' } },
    });
  }

  async claimBf(
    jobId: string,
    userId: string,
    expectedMeta: string | null,
    nextMeta: string,
  ): Promise<number> {
    const claimed = await this.prisma.aiJob.updateMany({
      where: { id: jobId, userId, status: "done", meta: expectedMeta },
      data: { meta: nextMeta },
    });
    return claimed.count;
  }

  async bfMeta(jobId: string): Promise<string | null> {
    const cur = await this.prisma.aiJob.findUnique({
      where: { id: jobId },
      select: { meta: true },
    });
    return cur?.meta ?? null;
  }

  async recordBfCost(jobId: string, cost: number, meta: string): Promise<void> {
    await this.prisma.aiJob.update({
      where: { id: jobId },
      data: { costUsd: { increment: cost }, meta },
    });
  }
}
