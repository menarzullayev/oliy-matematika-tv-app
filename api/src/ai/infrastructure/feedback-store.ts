import type { PrismaService } from "../../prisma/prisma.service";
import type {
  FbRating,
  FeedbackRecord,
  FeedbackStore,
  FeedbackUpdate,
} from "../application/feedback";

/** Only image solutions carry feedback. */
const FEEDBACK_KIND = "image_solve";

/** Prisma implementation of the feedback store (the composite key jobId + userId). */
export class PrismaFeedbackStore implements FeedbackStore {
  constructor(private readonly prisma: PrismaService) {}

  private where(jobId: string, userId: string) {
    return { jobId_userId: { jobId, userId } };
  }

  async find(jobId: string, userId: string): Promise<FeedbackRecord | null> {
    return this.prisma.aiFeedback.findUnique({ where: this.where(jobId, userId) });
  }

  async create(
    jobId: string,
    userId: string,
    rating: FbRating,
    source: "button" | "reaction",
  ): Promise<void> {
    await this.prisma.aiFeedback.create({ data: { jobId, userId, rating, source } });
  }

  async update(jobId: string, userId: string, data: FeedbackUpdate): Promise<void> {
    await this.prisma.aiFeedback.update({ where: this.where(jobId, userId), data });
  }

  async userIdOf(telegramId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({ where: { telegramId } });
    return user?.id ?? null;
  }

  async doneJobOwnedBy(telegramId: string, jobId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({ where: { telegramId } });
    if (!user) return null;
    const job = await this.prisma.aiJob.findFirst({
      where: { id: jobId, userId: user.id, kind: FEEDBACK_KIND, status: "done" },
    });
    return job ? user.id : null;
  }

  async reactionCandidates(userId: string): Promise<{ id: string; meta: string | null }[]> {
    return this.prisma.aiJob.findMany({
      where: {
        userId,
        kind: FEEDBACK_KIND,
        status: "done",
        meta: { contains: '"resultMsgId":' },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, meta: true },
    });
  }

  async ratingsSince(
    from: Date,
  ): Promise<{ rating: string; reason: string | null; createdAt: Date }[]> {
    return this.prisma.aiFeedback.findMany({
      where: { createdAt: { gte: from } },
      select: { rating: true, reason: true, createdAt: true },
    });
  }

  async recheckCounts(): Promise<Record<string, number>> {
    const rc = await this.prisma.aiFeedback.groupBy({
      by: ["recheckStatus"],
      where: { recheckStatus: { not: null } },
      _count: { _all: true },
    });
    const recheck: Record<string, number> = {};
    for (const g of rc) recheck[String(g.recheckStatus)] = g._count._all;
    return recheck;
  }
}
