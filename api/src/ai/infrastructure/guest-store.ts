import type { PrismaService } from "../../prisma/prisma.service";
import type { GuestStore, GuestUser, GuestUserCreate } from "../application/guest-store";

/** Prisma implementation of the guest store. */
export class PrismaGuestStore implements GuestStore {
  constructor(private readonly prisma: PrismaService) {}

  async upsertUser(create: GuestUserCreate): Promise<GuestUser> {
    return this.prisma.user.upsert({
      where: { telegramId: create.telegramId },
      create,
      update: {},
    });
  }

  async userByTelegram(telegramId: string): Promise<GuestUser | null> {
    return this.prisma.user.findUnique({ where: { telegramId } });
  }

  async jobStatus(jobId: string): Promise<{ status: string } | null> {
    return this.prisma.aiJob.findUnique({ where: { id: jobId }, select: { status: true } });
  }

  async ownerTelegramOf(jobId: string): Promise<string | null> {
    const job = await this.prisma.aiJob.findUnique({
      where: { id: jobId },
      include: { user: { select: { telegramId: true } } },
    });
    return job?.user.telegramId ?? null;
  }

  async ownedJob(
    jobId: string,
    userId: string,
  ): Promise<{ id: string; status: string; meta: string | null; createdAt: Date } | null> {
    return this.prisma.aiJob.findFirst({ where: { id: jobId, userId } });
  }
}
