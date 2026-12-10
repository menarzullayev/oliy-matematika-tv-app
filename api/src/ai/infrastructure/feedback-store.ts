import type { PrismaService } from "../../prisma/prisma.service";
import type {
  FbRating,
  FeedbackRecord,
  FeedbackStore,
  FeedbackUpdate,
} from "../application/feedback";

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
}
