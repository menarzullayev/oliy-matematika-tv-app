import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { PRACTICE_KINDS } from "../../common/kinds";
import type { TestsRepository } from "../application/tests.repository";

/** Prisma adapter of the tests port. The where, include, select and order of each read are the ones the service had. */
@Injectable()
export class PrismaTestsRepository implements TestsRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ─── catalogue ───
  listCollectionsActive() {
    return this.prisma.testCollection.findMany({
      where: { isDeleted: false, isActive: true },
      include: { translations: true, _count: { select: { items: true } } },
      orderBy: { order: "asc" },
    });
  }

  findCollectionDetail(id: string) {
    return this.prisma.testCollection.findFirst({
      where: { id, isDeleted: false },
      include: {
        translations: true,
        items: {
          orderBy: { order: "asc" },
          include: {
            test: {
              include: { translations: true, _count: { select: { questions: true } } },
            },
          },
        },
      },
    });
  }

  listActiveTests() {
    return this.prisma.test.findMany({
      where: { isDeleted: false, isActive: true },
      include: { translations: true, _count: { select: { questions: true } } },
      orderBy: { createdAt: "desc" },
    });
  }

  findTestAccess(id: string) {
    return this.prisma.test.findFirst({
      where: { id, isDeleted: false },
      select: { tier: true, isDemo: true, isActive: true },
    });
  }

  findTestDetail(id: string) {
    return this.prisma.test.findFirst({
      where: { id, isDeleted: false },
      include: {
        translations: true,
        questions: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: {
            translations: true,
            options: {
              where: { isDeleted: false },
              orderBy: { order: "asc" },
              include: { translations: true },
            },
          },
        },
      },
    });
  }

  findActiveTestForStart(id: string) {
    return this.prisma.test.findFirst({ where: { id, isDeleted: false, isActive: true } });
  }

  findActiveTestForAccess(id: string) {
    return this.prisma.test.findFirst({
      where: { id, isDeleted: false, isActive: true },
      select: { tier: true, isDemo: true },
    });
  }

  // ─── users ───
  findUserAccess(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { isPremium: true, role: true, telegramId: true, language: true },
    });
  }

  findUserTelegramId(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId }, select: { telegramId: true } });
  }

  // ─── attempts ───
  findOpenAttempt(userId: string, testId: string, kind: string) {
    return this.prisma.attempt.findFirst({
      where: { userId, testId, status: "in_progress", kind },
      orderBy: { startedAt: "desc" },
    });
  }

  createAttempt(data: unknown) {
    return this.prisma.attempt.create({ data: data as never });
  }

  findOpenAttemptsWithTest(userId: string) {
    return this.prisma.attempt.findMany({
      where: { userId, status: "in_progress", testId: { not: null } },
      orderBy: { startedAt: "desc" },
      include: {
        test: {
          select: { timeLimit: true, isDeleted: true, isActive: true, tier: true, isDemo: true },
        },
      },
      take: 10,
    });
  }

  findAttempt(id: string) {
    return this.prisma.attempt.findUnique({ where: { id } });
  }

  findAttemptOwner(id: string) {
    return this.prisma.attempt.findUnique({ where: { id }, select: { userId: true } });
  }

  findAttemptForAnswer(id: string) {
    return this.prisma.attempt.findUnique({
      where: { id },
      include: { test: { select: { timeLimit: true } } },
    });
  }

  findAttemptForFinish(id: string) {
    return this.prisma.attempt.findUnique({
      where: { id },
      include: {
        answers: true,
        test: {
          select: {
            passScore: true,
            questions: { where: { isDeleted: false }, select: { id: true } },
          },
        },
      },
    });
  }

  findAttemptForReview(id: string) {
    const questionInclude = {
      translations: true,
      topic: { include: { translations: true } }, // [T17] mavzu kesimi
      options: {
        where: { isDeleted: false },
        orderBy: { order: "asc" as const },
        include: { translations: true },
      },
    };
    return this.prisma.attempt.findUnique({
      where: { id },
      include: {
        answers: true,
        test: {
          include: {
            translations: true,
            questions: {
              where: { isDeleted: false },
              orderBy: { order: "asc" },
              include: questionInclude,
            },
          },
        },
      },
    });
  }

  findQuestionsWithOptions(ids: string[]) {
    return this.prisma.question.findMany({
      where: { id: { in: ids } },
      include: {
        translations: true,
        topic: { include: { translations: true } },
        options: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
  }

  findAttemptForShare(id: string) {
    return this.prisma.attempt.findUnique({
      where: { id },
      include: {
        test: { include: { translations: true } },
        user: { select: { telegramId: true } },
      },
    });
  }

  findPreviousCompleted(input: {
    userId: string;
    testId: string;
    beforeStartedAt: Date;
    excludeId: string;
    excludedKinds: string[];
  }) {
    return this.prisma.attempt.findFirst({
      where: {
        userId: input.userId,
        testId: input.testId,
        status: "completed",
        kind: { notIn: input.excludedKinds },
        startedAt: { lt: input.beforeStartedAt },
        id: { not: input.excludeId },
      },
      orderBy: { startedAt: "desc" },
      select: { percentage: true },
    });
  }

  listRecentAttempts(userId: string) {
    return this.prisma.attempt.findMany({
      where: { userId },
      orderBy: { startedAt: "desc" },
      take: 50,
      include: {
        test: { include: { translations: true, _count: { select: { questions: true } } } },
      },
    });
  }

  async finalizeAttempt(id: string, data: { finishedAt: Date; score: number; percentage: number }) {
    await this.prisma.attempt.update({
      where: { id },
      data: {
        status: "completed",
        finishedAt: data.finishedAt,
        score: data.score,
        percentage: data.percentage,
      },
    });
  }

  countRealCompletedAttempts(userId: string) {
    return this.prisma.attempt.count({
      where: { userId, status: "completed", kind: { notIn: [...PRACTICE_KINDS] } },
    });
  }

  // ─── answers ───
  findAnswerLog(attemptId: string, questionId: string) {
    return this.prisma.answerLog.findUnique({
      where: { attemptId_questionId: { attemptId, questionId } },
    });
  }

  async updateAnswerLog(
    id: string,
    data: { optionId: string; isCorrect: boolean; answeredAt: Date },
  ) {
    await this.prisma.answerLog.update({ where: { id }, data });
  }

  async createAnswerLog(data: {
    attemptId: string;
    questionId: string;
    optionId: string;
    isCorrect: boolean;
  }) {
    await this.prisma.answerLog.create({ data });
  }

  listAnswerLogsForAttempt(attemptId: string) {
    return this.prisma.answerLog.findMany({
      where: { attemptId },
      orderBy: { answeredAt: "asc" },
    });
  }

  listCompletedAnswerLogs(userId: string) {
    return this.prisma.answerLog.findMany({
      where: { attempt: { userId, status: "completed" } },
      orderBy: { answeredAt: "asc" },
      select: { questionId: true, isCorrect: true, answeredAt: true },
    });
  }

  findOption(input: { optionId: string; questionId: string; testId: string | null }) {
    return this.prisma.option.findFirst({
      where: {
        id: input.optionId,
        questionId: input.questionId,
        isDeleted: false,
        question: {
          isDeleted: false,
          ...(input.testId ? { testId: input.testId } : {}),
        },
      },
    });
  }

  findQuestionExplanations(questionId: string) {
    return this.prisma.questionTranslation.findMany({ where: { questionId } });
  }

  findQuestionsByIds(ids: string[], requireActive: boolean) {
    return this.prisma.question.findMany({
      where: {
        id: { in: ids },
        isDeleted: false,
        ...(requireActive ? { isActive: true } : {}),
      },
      include: {
        translations: true,
        topic: { include: { translations: true } },
        options: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
  }

  // ─── review queue ───
  countDueReviewItems(userId: string, now: Date) {
    return this.prisma.reviewItem.count({
      where: { userId, suspended: false, dueAt: { lte: now } },
    });
  }

  countSuspendedReviewItems(userId: string) {
    return this.prisma.reviewItem.count({ where: { userId, suspended: true } });
  }

  findNextReviewDue(userId: string, now: Date) {
    return this.prisma.reviewItem.findFirst({
      where: { userId, suspended: false, dueAt: { gt: now } },
      orderBy: { dueAt: "asc" },
      select: { dueAt: true },
    });
  }

  listDueReviewItems(userId: string, now: Date, take: number) {
    return this.prisma.reviewItem.findMany({
      where: { userId, suspended: false, dueAt: { lte: now } },
      orderBy: { dueAt: "asc" },
      take,
    });
  }

  async upsertReviewItem(
    userId: string,
    questionId: string,
    enqueue: { stage: number; dueAt: Date },
  ) {
    await this.prisma.reviewItem.upsert({
      where: { userId_questionId: { userId, questionId } },
      create: { userId, questionId },
      update: { stage: enqueue.stage, dueAt: enqueue.dueAt },
    });
  }

  findReviewItem(userId: string, questionId: string) {
    return this.prisma.reviewItem.findUnique({
      where: { userId_questionId: { userId, questionId } },
    });
  }

  async deleteReviewItem(id: string) {
    await this.prisma.reviewItem.delete({ where: { id } });
  }

  async updateReviewItem(id: string, data: unknown) {
    await this.prisma.reviewItem.update({ where: { id }, data: data as never });
  }

  // ─── psycho prompt ───
  countPsychoSimulators() {
    return this.prisma.simulator.count({
      where: { isDeleted: false, isActive: true, mode: "psycho" },
    });
  }
}
