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
  createPracticeQuestion(data: PracticeQuestionCreate): Promise<{ id: string }>;
  /** The stored question with this dedupe key, or null. */
  practiceByDedupe(dedupeKey: string): Promise<{ id: string } | null>;
  /** Counts one more time the question was sent. */
  markServed(id: string): Promise<void>;
  /** The user's id for a Telegram id, or null. */
  userIdOf(telegramId: string): Promise<string | null>;
  /** One of the user's jobs (any status), or null. */
  ownedJob(
    jobId: string,
    userId: string,
  ): Promise<{ id: string; status: string; meta: string | null; createdAt: Date } | null>;
  /** The user's practice jobs that are running (meta carries the running state). */
  runningJobsOf(userId: string): Promise<{ id: string; meta: string | null }[]>;
  /** How many of the user's practice jobs finished since `since`. */
  doneSince(userId: string, since: Date): Promise<number>;
  /** Atomic claim: moves a done practice job to running only while its meta is still `expectedMeta`; returns rows changed. */
  claimJob(
    jobId: string,
    userId: string,
    expectedMeta: string | null,
    nextMeta: string,
  ): Promise<number>;
  /** The current meta of a job, or null. */
  jobMeta(jobId: string): Promise<string | null>;
  setJobMeta(jobId: string, meta: string): Promise<void>;
  /** Verified stored questions for the topic, least served first. */
  storedQuestions(subject: string, stem: string | null, n: number): Promise<PracticeRow[]>;
}
