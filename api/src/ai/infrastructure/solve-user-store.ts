import type { PrismaService } from "../../prisma/prisma.service";
import type { SolveUser, SolveUserCreate, SolveUserStore } from "../application/solve-user-store";

/** Prisma implementation of the request path's user and queue store. */
export class PrismaSolveUserStore implements SolveUserStore {
  constructor(private readonly prisma: PrismaService) {}

  async upsertUser(create: SolveUserCreate): Promise<SolveUser> {
    return this.prisma.user.upsert({
      where: { telegramId: create.telegramId },
      create,
      update: {},
    });
  }

  async setReplyLang(telegramId: string, code: string): Promise<number> {
    const r = await this.prisma.user.updateMany({
      where: { telegramId },
      data: { replyLang: code },
    });
    return r.count;
  }

  async queuedCandidates(
    take: number,
  ): Promise<{ id: string; userId: string; meta: string | null; createdAt: Date }[]> {
    return this.prisma.aiJob.findMany({
      where: { status: "queued" },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
      take,
    });
  }

  async claimQueued(jobId: string): Promise<number> {
    const r = await this.prisma.aiJob.updateMany({
      where: { id: jobId, status: "queued" },
      data: { status: "running" },
    });
    return r.count;
  }

  async activeAheadCount(excludeJobId: string): Promise<number> {
    return this.prisma.aiJob.count({
      where: { status: { in: ["queued", "running"] }, id: { not: excludeJobId } },
    });
  }
}
