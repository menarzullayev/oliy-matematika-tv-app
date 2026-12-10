export const BANK_TYPES = ["single_choice", "multi_select"];
export const BANK_IMPORT_LIMIT = 300;

/** One stored practice question, as the quiz delivers it. */
export interface PracticeRow {
  id: string;
  stem: string;
  options: string;
  correctOptionIds: string;
  explanation: string;
}

/** A practice question to store (the bank import or an AI generation). */
export interface PracticeQuestionCreate {
  subject: string;
  topic: string;
  lang: string;
  stem: string;
  options: string;
  correctOptionIds: string;
  explanation: string;
  source: string;
  sourceRef?: string;
  verified: boolean;
  dedupeKey: string;
}

/** Persistence of the practice question bank. Prisma adapter: infrastructure/quiz-store.ts. */
export interface QuizStore {
  /** Published bank questions for a subject (and topic stem), capped at the import limit. */
  bankRowsFor(
    subject: string,
    stem: string | null,
  ): Promise<
    {
      id: string;
      type: string;
      translations: { lang: string; content: string; explanation?: string | null }[];
      topic: { translations: { lang: string; name: string }[] } | null;
      test: { module: { translations: { lang: string; name: string }[] } | null };
      options: {
        isCorrect: boolean;
        translations: { lang: string; text: string | null }[];
      }[];
    }[]
  >;
  /** The keys among these that are already stored. */
  existingBankKeys(keys: string[]): Promise<Set<string>>;
  /** Stores a practice question; throws when the unique dedupe key is already taken (a lost race). */
  createPracticeQuestion(data: PracticeQuestionCreate): Promise<void>;
  /** Verified stored questions for the topic, least served first. */
  storedQuestions(subject: string, stem: string | null, n: number): Promise<PracticeRow[]>;
}
