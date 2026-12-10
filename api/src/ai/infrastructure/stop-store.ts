import type { PrismaService } from "../../prisma/prisma.service";
import { STOP_ACTIVE, type StopJob, type StopStore } from "../application/stop";

/** Prisma implementation of the stop store. */
export class PrismaStopStore implements StopStore {
  constructor(private readonly prisma: PrismaService) {}

  async userIdOf(telegramId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({ where: { telegramId } });
    return user?.id ?? null;
  }

  async jobOf(jobId: string): Promise<StopJob | null> {
    return this.prisma.aiJob.findUnique({
      where: { id: jobId },
      select: { id: true, userId: true, status: true },
    });
  }

  async activeJobsOf(userId: string): Promise<StopJob[]> {
    return this.prisma.aiJob.findMany({
      where: { userId, status: { in: STOP_ACTIVE } },
      select: { id: true, userId: true, status: true },
    });
  }

  async stopActive(jobId: string, userId: string, now: Date): Promise<number> {
    const r = await this.prisma.aiJob.updateMany({
      where: { id: jobId, userId, status: { in: STOP_ACTIVE } },
      data: { status: "failed", error: "stopped_by_user", finishedAt: now },
    });
    return r.count;
  }
}
