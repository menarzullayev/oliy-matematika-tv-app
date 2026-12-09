/**
 * Port of the tests feature. The Prisma adapter is bound in tests.module.ts.
 * Two more tokens sit in this file: the read cache (Redis) and the Telegram notifier (sendMessage and the prepared share message).
 * Result shapes with includes are returned as the adapter's Prisma rows; the service reads the fields it needs.
 */
export const TESTS_REPOSITORY = Symbol("TESTS_REPOSITORY");
export const TESTS_CACHE = Symbol("TESTS_CACHE");
export const TESTS_NOTIFIER = Symbol("TESTS_NOTIFIER");

export interface TestsAttemptRow {
  id: string;
  userId: string;
  testId: string | null;
  kind: string;
  status: string;
  meta: string | null;
  score: number;
  percentage: number;
  startedAt: Date;
  finishedAt: Date | null;
}

export interface TestsRepository {
  // catalogue
  listCollectionsActive(): Promise<any[]>;
  findCollectionDetail(id: string): Promise<any>;
  listActiveTests(): Promise<any[]>;
  findTestAccess(id: string): Promise<{ tier: string; isDemo: boolean; isActive: boolean } | null>;
  findTestDetail(id: string): Promise<any>;
  findActiveTestForStart(id: string): Promise<any>;
  findActiveTestForAccess(id: string): Promise<{ tier: string; isDemo: boolean } | null>;
  // users
  findUserAccess(
    userId: string,
  ): Promise<{ isPremium: boolean; role: string; telegramId?: string; language?: string } | null>;
  findUserTelegramId(userId: string): Promise<{ telegramId: string } | null>;
  // attempts
  findOpenAttempt(userId: string, testId: string, kind: string): Promise<TestsAttemptRow | null>;
  createAttempt(data: unknown): Promise<TestsAttemptRow>;
  findOpenAttemptsWithTest(userId: string): Promise<any[]>;
  findAttempt(id: string): Promise<TestsAttemptRow | null>;
  findAttemptOwner(id: string): Promise<{ userId: string } | null>;
  findAttemptForAnswer(id: string): Promise<any>;
  findAttemptForFinish(id: string): Promise<any>;
  findAttemptForReview(id: string): Promise<any>;
  findAttemptForShare(id: string): Promise<any>;
  findPreviousCompleted(input: {
    userId: string;
    testId: string;
    beforeStartedAt: Date;
    excludeId: string;
    excludedKinds: string[];
  }): Promise<{ percentage: number } | null>;
  listRecentAttempts(userId: string): Promise<any[]>;
  finalizeAttempt(
    id: string,
    data: { finishedAt: Date; score: number; percentage: number },
  ): Promise<void>;
  // answers
  findAnswerLog(attemptId: string, questionId: string): Promise<any>;
  updateAnswerLog(
    id: string,
    data: { optionId: string; isCorrect: boolean; answeredAt: Date },
  ): Promise<void>;
  createAnswerLog(data: {
    attemptId: string;
    questionId: string;
    optionId: string;
    isCorrect: boolean;
  }): Promise<void>;
  listAnswerLogsForAttempt(attemptId: string): Promise<any[]>;
  listCompletedAnswerLogs(userId: string): Promise<any[]>;
  findOption(input: {
    optionId: string;
    questionId: string;
    testId: string | null;
  }): Promise<{ id: string; isCorrect: boolean } | null>;
  findQuestionExplanations(
    questionId: string,
  ): Promise<{ lang: string; explanation: string | null }[]>;
  findQuestionsByIds(ids: string[], requireActive: boolean): Promise<any[]>;
  findQuestionsWithOptions(ids: string[]): Promise<any[]>;
  // review queue
  countDueReviewItems(userId: string, now: Date): Promise<number>;
  countSuspendedReviewItems(userId: string): Promise<number>;
  findNextReviewDue(userId: string, now: Date): Promise<{ dueAt: Date } | null>;
  listDueReviewItems(userId: string, now: Date, take: number): Promise<any[]>;
  upsertReviewItem(
    userId: string,
    questionId: string,
    enqueue: { stage: number; dueAt: Date },
  ): Promise<void>;
  findReviewItem(userId: string, questionId: string): Promise<any>;
  deleteReviewItem(id: string): Promise<void>;
  updateReviewItem(id: string, data: unknown): Promise<void>;
  // psycho prompt
  countPsychoSimulators(): Promise<number>;
  countRealCompletedAttempts(userId: string): Promise<number>;
  // reads for the test catalogue lists used by the psycho prompt and the list cache are above
}

export interface TestsCache {
  cached<T>(key: string, ttlSec: number, loader: () => Promise<T>): Promise<T>;
}

export interface TestsNotifier {
  /** sendMessage with an inline web-app button (best effort; errors are thrown to the caller). */
  sendPsychoPrompt(input: {
    chatId: string;
    text: string;
    buttonText: string;
    url: string;
  }): Promise<void>;
  /** savePreparedInlineMessage; returns the prepared message id when Telegram accepted it. */
  savePreparedResult(input: {
    userId: number;
    resultId: string;
    text: string;
  }): Promise<{ ok: boolean; id?: string }>;
}
