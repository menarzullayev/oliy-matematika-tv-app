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

  async createPracticeQuestion(data: PracticeQuestionCreate): Promise<void> {
    await this.prisma.practiceQuestion.create({ data });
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
