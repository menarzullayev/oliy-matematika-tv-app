/**
 * Port of the admin test editor: tests, their questions and options. Each method is one query of the old code;
 * the adapter keeps the same filters, includes and ordering. Input shapes are plain data; the adapter maps them to
 * the database's nested writes.
 */

export const ADMIN_TESTS_REPOSITORY = Symbol("ADMIN_TESTS_REPOSITORY");

export interface TestTranslationInput {
  lang: string;
  title: string;
  description?: string;
}

export interface OptionTranslationInput {
  lang: string;
  text: string;
}

export interface OptionInput {
  order: number;
  isCorrect: boolean;
  translations: OptionTranslationInput[];
}

export interface QuestionTranslationInput {
  lang: string;
  content: string;
  explanation: string | null;
}

export interface QuestionInput {
  type: string;
  topicId: string | null;
  points: number;
  order: number;
  translations: QuestionTranslationInput[];
  options: OptionInput[];
}

export interface TestInput {
  moduleId: string | null;
  timeLimit: number;
  tier: string;
  isDemo: boolean;
  kind: string;
  passScore: number;
  translations: TestTranslationInput[];
  questions: QuestionInput[];
}

export interface TestUpdate {
  moduleId?: string | null;
  timeLimit?: number;
  tier?: string;
  isDemo?: boolean;
  kind?: string;
  passScore?: number;
  isActive?: boolean;
}

export interface QuestionUpdate {
  type?: string;
  points?: number;
  order?: number;
  topicId?: string | null;
  isActive?: boolean;
}

export interface QuestionTranslationUpsert {
  lang: string;
  create: { content: string; explanation: string | null };
  update: { content: string; explanation?: string | null };
}

export interface OptionUpdate {
  order?: number;
  isCorrect?: boolean;
}

export interface TestListRow {
  id: string;
  tier: string;
  isDemo: boolean;
  translations: { lang: string; title: string }[];
  _count: { questions: number };
}

export interface TestDetailRow {
  id: string;
  moduleId: string | null;
  timeLimit: number;
  tier: string;
  isDemo: boolean;
  kind: string;
  passScore: number;
  isActive: boolean;
  translations: { lang: string; title: string }[];
  questions: {
    id: string;
    topicId: string | null;
    points: number;
    order: number;
    translations: { lang: string; content: string; explanation: string | null }[];
    options: {
      id: string;
      isCorrect: boolean;
      order: number;
      translations: { lang: string; text: string }[];
    }[];
  }[];
}

export interface AdminTestsRepository {
  // tests
  createTest(input: TestInput): Promise<{ id: string; questionCount: number }>;
  listTests(): Promise<TestListRow[]>;
  findTest(id: string): Promise<{ id: string } | null>;
  findActiveTestDetail(id: string): Promise<TestDetailRow | null>;
  softDeleteTest(id: string, deletedAt: Date): Promise<void>;
  updateTest(id: string, data: TestUpdate): Promise<{ id: string }>;

  // questions
  createQuestion(
    testId: string,
    input: QuestionInput,
  ): Promise<{ id: string; optionCount: number }>;
  findQuestion(id: string): Promise<{ id: string } | null>;
  updateQuestion(id: string, data: QuestionUpdate): Promise<void>;
  upsertQuestionTranslation(questionId: string, t: QuestionTranslationUpsert): Promise<void>;
  softDeleteQuestion(id: string): Promise<void>;

  // options
  createOption(questionId: string, input: OptionInput): Promise<{ id: string }>;
  findOption(id: string): Promise<{ id: string } | null>;
  updateOption(id: string, data: OptionUpdate): Promise<void>;
  upsertOptionTranslation(optionId: string, t: OptionTranslationInput): Promise<void>;
  softDeleteOption(id: string): Promise<void>;
}
