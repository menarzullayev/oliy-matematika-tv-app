import type { PrismaService } from "../../prisma/prisma.service";
import type { SetupStore } from "../application/setup-store";

/** Prisma implementation of the AI setup store. */
export class PrismaSetupStore implements SetupStore {
  constructor(private readonly prisma: PrismaService) {}

  async upsertConfig(
    create: { provider?: string },
    update: { provider?: string },
  ): Promise<{ provider: string }> {
    return this.prisma.aiConfig.upsert({ where: { id: "singleton" }, create, update });
  }

  async replyPrefs(
    telegramId: string,
  ): Promise<{ replyLang: string | null; tgLanguage: string | null } | null> {
    return this.prisma.user.findUnique({
      where: { telegramId },
      select: { replyLang: true, tgLanguage: true },
    });
  }

  async setReplyLang(userId: string, replyLang: string): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { replyLang } });
  }

  async activeJobCount(userId: string): Promise<number> {
    return this.prisma.aiJob.count({
      where: { userId, status: { in: ["queued", "running"] } },
    });
  }
}
