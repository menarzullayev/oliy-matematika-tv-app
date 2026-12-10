import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  AdminTestsRepository,
  OptionInput,
  OptionTranslationInput,
  OptionUpdate,
  QuestionInput,
  QuestionTranslationUpsert,
  QuestionUpdate,
  TestDetailRow,
  TestInput,
  TestListRow,
  TestUpdate,
} from "../application/admin-tests.repository";

@Injectable()
export class PrismaAdminTestsRepository implements AdminTestsRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ── tests ──
  async createTest(input: TestInput) {
    const test = await this.prisma.test.create({
      data: {
        moduleId: input.moduleId,
        timeLimit: input.timeLimit,
        tier: input.tier,
        isDemo: input.isDemo,
        kind: input.kind,
        passScore: input.passScore, // [T16]
        translations: { create: input.translations },
        questions: {
          create: input.questions.map((q) => ({
            type: q.type,
            topicId: q.topicId, // [T17]
            points: q.points,
            order: q.order,
            translations: { create: q.translations },
            options: { create: q.options.map(optionData) },
          })),
        },
      },
      include: { _count: { select: { questions: true } } },
    });
    return { id: test.id, questionCount: test._count.questions };
  }

  listTests(): Promise<TestListRow[]> {
    return this.prisma.test.findMany({
      where: { isDeleted: false },
      include: { translations: true, _count: { select: { questions: true } } },
      orderBy: { createdAt: "desc" },
    });
  }

  findTest(id: string) {
    return this.prisma.test.findUnique({ where: { id } });
  }

  findActiveTestDetail(id: string): Promise<TestDetailRow | null> {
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

  async softDeleteTest(id: string, deletedAt: Date) {
    await this.prisma.test.update({ where: { id }, data: { isDeleted: true, deletedAt } });
  }

  updateTest(id: string, data: TestUpdate) {
    return this.prisma.test.update({
      where: { id },
      data: {
        moduleId: data.moduleId,
        timeLimit: data.timeLimit,
        tier: data.tier,
        isDemo: data.isDemo,
        kind: data.kind,
        passScore: data.passScore,
        isActive: data.isActive,
      },
    });
  }

  // ── questions ──
  async createQuestion(testId: string, input: QuestionInput) {
    const question = await this.prisma.question.create({
      data: {
        testId,
        type: input.type,
        points: input.points,
        order: input.order,
        topicId: input.topicId, // [T17]
        translations: { create: input.translations },
        options: { create: input.options.map(optionData) },
      },
      include: { _count: { select: { options: true } } },
    });
    return { id: question.id, optionCount: question._count.options };
  }

  findQuestion(id: string) {
    return this.prisma.question.findUnique({ where: { id } });
  }

  async updateQuestion(id: string, data: QuestionUpdate) {
    await this.prisma.question.update({
      where: { id },
      data: {
        type: data.type,
        points: data.points,
        order: data.order,
        topicId: data.topicId,
        isActive: data.isActive,
      },
    });
  }

  async upsertQuestionTranslation(questionId: string, t: QuestionTranslationUpsert) {
    await this.prisma.questionTranslation.upsert({
      where: { questionId_lang: { questionId, lang: t.lang } },
      create: { questionId, lang: t.lang, ...t.create },
      update: t.update,
    });
  }

  async softDeleteQuestion(id: string) {
    await this.prisma.question.update({ where: { id }, data: { isDeleted: true } });
  }

  // ── options ──
  async createOption(questionId: string, input: OptionInput) {
    const option = await this.prisma.option.create({
      data: {
        questionId,
        order: input.order,
        isCorrect: input.isCorrect,
        translations: { create: input.translations },
      },
    });
    return { id: option.id };
  }

  findOption(id: string) {
    return this.prisma.option.findUnique({ where: { id } });
  }

  async updateOption(id: string, data: OptionUpdate) {
    await this.prisma.option.update({
      where: { id },
      data: { order: data.order, isCorrect: data.isCorrect },
    });
  }

  async upsertOptionTranslation(optionId: string, t: OptionTranslationInput) {
    await this.prisma.optionTranslation.upsert({
      where: { optionId_lang: { optionId, lang: t.lang } },
      create: { optionId, lang: t.lang, text: t.text },
      update: { text: t.text },
    });
  }

  async softDeleteOption(id: string) {
    await this.prisma.option.update({ where: { id }, data: { isDeleted: true } });
  }
}

/** A question's option as the nested create writes it. */
function optionData(o: OptionInput) {
  return { order: o.order, isCorrect: o.isCorrect, translations: { create: o.translations } };
}
