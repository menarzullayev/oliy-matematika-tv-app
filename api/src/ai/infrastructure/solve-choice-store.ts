import type { PrismaService } from "../../prisma/prisma.service";
import type { SolveChoiceStore } from "../application/choice";

/** Prisma implementation of the photo choice store. */
export class PrismaSolveChoiceStore implements SolveChoiceStore {
  constructor(private readonly prisma: PrismaService) {}

  async userIdByTelegram(telegramId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({ where: { telegramId } });
    return user?.id ?? null;
  }

  async awaitingJobOf(
    jobId: string,
    userId: string,
  ): Promise<{ id: string; meta: string | null } | null> {
    return this.prisma.aiJob.findFirst({ where: { id: jobId, userId, status: "awaiting" } });
  }

  async markAwaiting(jobId: string, costUsd: number, meta: string): Promise<void> {
    await this.prisma.aiJob.updateMany({
      where: { id: jobId, status: { in: ["queued", "running"] } }, // [workstream U] a stop (failed) must not be overwritten
      data: { status: "awaiting", costUsd, meta },
    });
  }

  async cancelAwaiting(jobId: string): Promise<number> {
    const r = await this.prisma.aiJob.updateMany({
      where: { id: jobId, status: "awaiting" },
      data: { status: "failed", error: "cancelled", finishedAt: new Date() },
    });
    return r.count;
  }

  async selectAwaiting(jobId: string, meta: string): Promise<number> {
    const r = await this.prisma.aiJob.updateMany({
      where: { id: jobId, status: "awaiting" },
      data: { status: "queued", meta },
    });
    return r.count;
  }

  async awaitingBefore(cutoff: Date, take: number): Promise<{ id: string }[]> {
    return this.prisma.aiJob.findMany({
      where: { status: "awaiting", createdAt: { lt: cutoff } },
      take,
    });
  }

  async failAwaitingTimeout(jobId: string, now: Date): Promise<number> {
    const r = await this.prisma.aiJob.updateMany({
      where: { id: jobId, status: "awaiting" },
      data: { status: "failed", error: "choice_timeout", finishedAt: now },
    });
    return r.count;
  }
}
