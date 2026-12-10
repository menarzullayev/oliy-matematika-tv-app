import type { PrismaService } from "../../prisma/prisma.service";
import {
  BANK_IMPORT_LIMIT,
  BANK_TYPES,
  type PracticeQuestionCreate,
  type PracticeRow,
  type QuizStore,
} from "../application/quiz-store";

/** Prisma implementation of the practice question bank store. */
export class PrismaQuizStore implements QuizStore {
  constructor(private readonly prisma: PrismaService) {}

  async bankRowsFor(subject: string, stem: string | null) {
    return this.prisma.question.findMany({
      where: {
        isActive: true,
        isDeleted: false,
        type: { in: BANK_TYPES },
        test: { module: { translations: { some: { name: { contains: subject } } } } },
        ...(stem ? { topic: { translations: { some: { name: { contains: stem } } } } } : {}),
      },
      take: BANK_IMPORT_LIMIT,
      orderBy: { id: "asc" },
      include: {
        translations: true,
        topic: { include: { translations: true } },
        test: { include: { module: { include: { translations: true } } } },
        options: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
  }

  async existingBankKeys(keys: string[]): Promise<Set<string>> {
    const found = await this.prisma.practiceQuestion.findMany({
      where: { dedupeKey: { in: keys } },
      select: { dedupeKey: true },
    });
    return new Set(found.map((x) => x.dedupeKey));
  }

  async createPracticeQuestion(data: PracticeQuestionCreate): Promise<{ id: string }> {
    return this.prisma.practiceQuestion.create({ data });
  }

  async practiceByDedupe(dedupeKey: string): Promise<{ id: string } | null> {
    return this.prisma.practiceQuestion.findUnique({ where: { dedupeKey } });
  }

  async markServed(id: string): Promise<void> {
    await this.prisma.practiceQuestion.update({
      where: { id },
      data: { servedCount: { increment: 1 } },
    });
  }

  async userIdOf(telegramId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({ where: { telegramId } });
    return user?.id ?? null;
  }

  async ownedJob(
    jobId: string,
    userId: string,
  ): Promise<{ id: string; status: string; meta: string | null; createdAt: Date } | null> {
    return this.prisma.aiJob.findFirst({ where: { id: jobId, userId } });
  }

  async runningJobsOf(userId: string): Promise<{ id: string; meta: string | null }[]> {
    return this.prisma.aiJob.findMany({
      where: { userId, meta: { contains: '"qzState":"running"' } },
      select: { id: true, meta: true },
    });
  }

  async doneSince(userId: string, since: Date): Promise<number> {
    return this.prisma.aiJob.count({
      where: { userId, createdAt: { gte: since }, meta: { contains: '"qzState":"done"' } },
    });
  }

  async claimJob(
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

  async jobMeta(jobId: string): Promise<string | null> {
    const cur = await this.prisma.aiJob.findUnique({
      where: { id: jobId },
      select: { meta: true },
    });
    return cur?.meta ?? null;
  }

  async setJobMeta(jobId: string, meta: string): Promise<void> {
    await this.prisma.aiJob.update({ where: { id: jobId }, data: { meta } });
  }

  async storedQuestions(subject: string, stem: string | null, n: number): Promise<PracticeRow[]> {
    return this.prisma.practiceQuestion.findMany({
      where: {
        verified: true,
        subject: { contains: subject },
        ...(stem ? { topic: { contains: stem } } : {}),
      },
      orderBy: [{ servedCount: "asc" }, { createdAt: "asc" }],
      take: n,
    });
  }
}
