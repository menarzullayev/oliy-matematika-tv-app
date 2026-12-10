import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  ADMIN_TESTS_REPOSITORY,
  type AdminTestsRepository,
  type OptionInput,
  type QuestionInput,
  type TestDetailRow,
  type TestInput,
  type TestUpdate,
} from "./admin-tests.repository";

export interface CreateTestDto {
  moduleId?: string | null;
  timeLimit?: number;
  tier?: string;
  isDemo?: boolean;
  kind?: string;
  passScore?: number; // [T16]
  translations: { lang: string; title: string; description?: string }[];
  questions: {
    type?: string;
    points?: number;
    order?: number;
    topicId?: string | null;
    translations: { lang: string; content: string; explanation?: string | null }[];
    options: {
      order?: number;
      isCorrect: boolean;
      translations: { lang: string; text: string }[];
    }[];
  }[];
}

export interface UpdateTestDto {
  moduleId?: string | null;
  timeLimit?: number;
  tier?: string;
  isDemo?: boolean;
  kind?: string;
  passScore?: number; // [T16] per-test o'tish chegarasi
  isActive?: boolean;
}

export interface AddQuestionDto {
  type?: string;
  points?: number;
  order?: number;
  topicId?: string | null; // [T17/T15] mavzu kesimi va interleaving shunga tayanadi
  translations: { lang: string; content: string; explanation?: string | null }[];
  options: { order?: number; isCorrect: boolean; translations: { lang: string; text: string }[] }[];
}

export interface UpdateQuestionDto {
  type?: string;
  points?: number;
  order?: number;
  topicId?: string | null; // [T17]
  isActive?: boolean;
  translations?: { lang: string; content: string; explanation?: string | null }[];
}

export interface AddOptionDto {
  order?: number;
  isCorrect: boolean;
  translations: { lang: string; text: string }[];
}

export interface UpdateOptionDto {
  order?: number;
  isCorrect?: boolean;
  translations?: { lang: string; text: string }[];
}

/** Admin test editor: tests, their questions and options. */
@Injectable()
export class AdminTestsService {
  constructor(@Inject(ADMIN_TESTS_REPOSITORY) private readonly repo: AdminTestsRepository) {}

  async createTest(dto: CreateTestDto) {
    const input: TestInput = {
      moduleId: dto.moduleId ?? null,
      timeLimit: dto.timeLimit ?? 0,
      tier: dto.tier ?? "free",
      isDemo: dto.isDemo ?? false,
      kind: dto.kind ?? "test",
      passScore: dto.passScore ?? 60, // [T16]
      translations: dto.translations,
      questions: (dto.questions ?? []).map((q, qi) => ({
        type: q.type ?? "single_choice",
        topicId: q.topicId ?? null, // [T17]
        points: q.points ?? 1,
        order: q.order ?? qi + 1,
        translations: q.translations.map((qt) => ({
          lang: qt.lang,
          content: qt.content,
          explanation: qt.explanation ?? null, // [T10]
        })),
        options: q.options.map((o, oi) => ({
          order: o.order ?? oi + 1,
          isCorrect: o.isCorrect,
          translations: o.translations,
        })),
      })),
    };
    return this.repo.createTest(input);
  }

  async listTests() {
    const tests = await this.repo.listTests();
    return tests.map((t) => ({
      id: t.id,
      title: t.translations.find((x) => x.lang === "uz")?.title ?? t.translations[0]?.title ?? "",
      tier: t.tier,
      isDemo: t.isDemo,
      questionCount: t._count.questions,
    }));
  }

  async softDelete(id: string) {
    const test = await this.repo.findTest(id);
    if (!test) throw new NotFoundException("Test topilmadi");
    await this.repo.softDeleteTest(id, new Date());
    return { id, deleted: true };
  }

  /**
   * Admin-only to'liq test detali — options.isCorrect BILAN (tahrirlash uchun).
   * [O6] `lang` bo'yicha tarjima qaytariladi (fallback: uz → birinchi mavjud),
   * shunda admin qaysi tilda o'qisa, o'sha tilda saqlaydi.
   */
  async getTestDetail(id: string, lang = "uz") {
    const test = await this.repo.findActiveTestDetail(id);
    if (!test) throw new NotFoundException("Test topilmadi");
    return detailView(test, lang);
  }

  async updateTest(id: string, dto: UpdateTestDto) {
    const test = await this.repo.findTest(id);
    if (!test) throw new NotFoundException("Test topilmadi");
    const data: TestUpdate = {
      moduleId: dto.moduleId !== undefined ? dto.moduleId : undefined, // null = uzish
      timeLimit: dto.timeLimit ?? undefined,
      tier: dto.tier ?? undefined,
      isDemo: dto.isDemo ?? undefined,
      kind: dto.kind ?? undefined,
      passScore: dto.passScore ?? undefined, // [T16]
      isActive: dto.isActive ?? undefined,
    };
    const updated = await this.repo.updateTest(id, data);
    return { id: updated.id, updated: true };
  }

  // ─────────────── Savol / Variant CRUD (mavjud testga) ───────────────
  async addQuestion(testId: string, dto: AddQuestionDto) {
    const test = await this.repo.findTest(testId);
    if (!test) throw new NotFoundException("Test topilmadi");
    const input: QuestionInput = {
      type: dto.type ?? "single_choice",
      topicId: dto.topicId ?? null, // [T17]
      points: dto.points ?? 1,
      order: dto.order ?? 0,
      translations: dto.translations.map((t) => ({
        lang: t.lang,
        content: t.content,
        explanation: t.explanation ?? null, // [T10]
      })),
      options: dto.options.map((o, oi) => ({
        order: o.order ?? oi + 1,
        isCorrect: o.isCorrect,
        translations: o.translations,
      })),
    };
    const question = await this.repo.createQuestion(testId, input);
    return { id: question.id, optionCount: question.optionCount };
  }

  async updateQuestion(id: string, dto: UpdateQuestionDto) {
    const q = await this.repo.findQuestion(id);
    if (!q) throw new NotFoundException("Savol topilmadi");
    await this.repo.updateQuestion(id, {
      type: dto.type ?? undefined,
      points: dto.points ?? undefined,
      order: dto.order ?? undefined,
      topicId: dto.topicId !== undefined ? dto.topicId : undefined, // [T17] null = uzish
      isActive: dto.isActive ?? undefined,
    });
    if (dto.translations) {
      for (const t of dto.translations) {
        await this.repo.upsertQuestionTranslation(id, {
          lang: t.lang,
          create: { content: t.content, explanation: t.explanation ?? null },
          update: {
            content: t.content,
            ...(t.explanation !== undefined ? { explanation: t.explanation } : {}),
          }, // [T10]
        });
      }
    }
    return { id, updated: true };
  }

  async softDeleteQuestion(id: string) {
    const q = await this.repo.findQuestion(id);
    if (!q) throw new NotFoundException("Savol topilmadi");
    await this.repo.softDeleteQuestion(id);
    return { id, deleted: true };
  }

  async addOption(questionId: string, dto: AddOptionDto) {
    const q = await this.repo.findQuestion(questionId);
    if (!q) throw new NotFoundException("Savol topilmadi");
    const input: OptionInput = {
      order: dto.order ?? 0,
      isCorrect: dto.isCorrect,
      translations: dto.translations,
    };
    const option = await this.repo.createOption(questionId, input);
    return { id: option.id };
  }

  async updateOption(id: string, dto: UpdateOptionDto) {
    const o = await this.repo.findOption(id);
    if (!o) throw new NotFoundException("Variant topilmadi");
    await this.repo.updateOption(id, {
      order: dto.order ?? undefined,
      isCorrect: dto.isCorrect ?? undefined,
    });
    if (dto.translations) {
      for (const t of dto.translations) {
        await this.repo.upsertOptionTranslation(id, { lang: t.lang, text: t.text });
      }
    }
    return { id, updated: true };
  }

  async softDeleteOption(id: string) {
    const o = await this.repo.findOption(id);
    if (!o) throw new NotFoundException("Variant topilmadi");
    await this.repo.softDeleteOption(id);
    return { id, deleted: true };
  }
}

/** Detail view for the editor: the translation in `lang`, falling back to uz, then the first one. */
function detailView(test: TestDetailRow, lang: string) {
  const pick = <T extends { lang: string }>(arr: T[]): T | undefined =>
    arr.find((x) => x.lang === lang) ?? arr.find((x) => x.lang === "uz") ?? arr[0];
  return {
    id: test.id,
    title: pick(test.translations)?.title ?? "",
    timeLimit: test.timeLimit,
    tier: test.tier,
    isDemo: test.isDemo,
    kind: test.kind,
    moduleId: test.moduleId, // [T30/№16]
    passScore: test.passScore, // [T16]
    isActive: test.isActive,
    questions: test.questions.map((q) => ({
      id: q.id,
      topicId: q.topicId, // [T17]
      content: pick(q.translations)?.content ?? "",
      explanation: pick(q.translations)?.explanation ?? null, // [T10]
      points: q.points,
      order: q.order,
      options: q.options.map((o) => ({
        id: o.id,
        text: pick(o.translations)?.text ?? "",
        isCorrect: o.isCorrect,
        order: o.order,
      })),
    })),
  };
}
