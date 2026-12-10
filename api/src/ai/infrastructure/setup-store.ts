import type { PrismaService } from "../../prisma/prisma.service";
import type { SetupStore, UserPrefsStore } from "../application/setup-store";

/** Prisma implementation of the AI setup store. */
export class PrismaSetupStore implements SetupStore {
  constructor(private readonly prisma: PrismaService) {}

  async upsertConfig(
    create: { provider?: string },
    update: { provider?: string },
  ): Promise<{ provider: string }> {
    return this.prisma.aiConfig.upsert({ where: { id: "singleton" }, create, update });
  }

  async setReplyLang(userId: string, replyLang: string): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { replyLang } });
  }

  async recordFailedRouterJob(input: {
    userId: string;
    error: string;
    costUsd: number;
    finishedAt: Date;
    meta: string;
  }): Promise<void> {
    await this.prisma.aiJob.create({
      data: {
        userId: input.userId,
        kind: "router",
        status: "failed",
        error: input.error,
        costUsd: input.costUsd,
        finishedAt: input.finishedAt,
        meta: input.meta,
      },
    });
  }

  async activeJobCount(userId: string): Promise<number> {
    return this.prisma.aiJob.count({
      where: { userId, status: { in: ["queued", "running"] } },
    });
  }
}

/** Prisma implementation of the user-preferences read (only the user table is touched). */
export class PrismaUserPrefsStore implements UserPrefsStore {
  constructor(private readonly prisma: Pick<PrismaService, "user">) {}

  async replyPrefs(
    telegramId: string,
  ): Promise<{ replyLang: string | null; tgLanguage: string | null } | null> {
    return this.prisma.user.findUnique({
      where: { telegramId },
      select: { replyLang: true, tgLanguage: true },
    });
  }
}
