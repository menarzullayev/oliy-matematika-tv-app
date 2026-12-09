/**
 * Port of the tests feature. The Prisma adapter is bound in tests.module.ts.
 * Two more tokens sit in this file: the read cache (Redis) and the Telegram notifier (sendMessage and the prepared share message).
 * Result shapes with includes are returned as the adapter's Prisma rows; the service reads the fields it needs.
 */
export const TESTS_REPOSITORY = Symbol("TESTS_REPOSITORY");
export const TESTS_CACHE = Symbol("TESTS_CACHE");
export const TESTS_NOTIFIER = Symbol("TESTS_NOTIFIER");

/** Translation row of any tests-feature table; each read selects the fields its service uses. */
export interface TrRow {
  lang: string;
  title?: string;
  name?: string;
  description?: string | null;
  content?: string;
  text?: string;
  explanation?: string | null;
}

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

export interface OptionRow {
  id: string;
  order: number;
  isCorrect: boolean;
  translations: TrRow[];
}

export interface QuestionRow {
  id: string;
  order: number;
  points: number;
  type: string;
  topicId: string | null;
  translations: TrRow[];
  options: OptionRow[];
  topic?: { translations: TrRow[] } | null;
}

export interface CollectionListRow {
  id: string;
  translations: TrRow[];
  _count: { items: number };
}

export interface CollectionTestRow {
  id: string;
  isDeleted: boolean;
  isActive: boolean;
  translations: TrRow[];
  timeLimit: number;
  tier: string;
  isDemo: boolean;
  kind: string;
  _count: { questions: number };
}

export interface CollectionDetailRow {
  id: string;
  translations: TrRow[];
  items: { test: CollectionTestRow }[];
}

export interface TestListRow {
  id: string;
  translations: TrRow[];
  timeLimit: number;
  tier: string;
  isDemo: boolean;
  kind: string;
  moduleId: string | null;
  _count: { questions: number };
}

export interface TestDetailRow {
  id: string;
  translations: TrRow[];
  timeLimit: number;
  questions: QuestionRow[];
}

export interface TestStartRow {
  id: string;
  kind: string;
  timeLimit: number;
  tier: string;
  isDemo: boolean;
}

export interface OpenAttemptRow extends TestsAttemptRow {
  test: {
    timeLimit: number;
    isDeleted: boolean;
    isActive: boolean;
    tier: string;
    isDemo: boolean;
  } | null;
}

export interface AttemptForAnswerRow extends TestsAttemptRow {
  test: { timeLimit: number } | null;
}

export interface AnswerLogRow {
  id: string;
  attemptId: string;
  questionId: string;
  optionId: string | null;
  isCorrect: boolean;
  answeredAt: Date;
}

export interface AttemptForFinishRow extends TestsAttemptRow {
  answers: AnswerLogRow[];
  test: { passScore: number; questions: { id: string }[] } | null;
}

export interface AttemptForReviewRow extends TestsAttemptRow {
  answers: AnswerLogRow[];
  test: { translations: TrRow[]; passScore: number; questions: QuestionRow[] } | null;
}

export interface AttemptForShareRow extends TestsAttemptRow {
  test: { translations: TrRow[] } | null;
  user: { telegramId: string };
}

export interface RecentAttemptRow extends TestsAttemptRow {
  test: { translations: TrRow[]; _count: { questions: number } } | null;
}

export interface ReviewItemRow {
  id: string;
  userId: string;
  questionId: string;
  stage: number;
  dueAt: Date;
  lapses: number;
  correctDays: number;
  lastCorrectAt: Date | null;
  suspended: boolean;
}

export interface ReviewItemUpdate {
  stage?: number;
  correctDays?: number;
  lastCorrectAt?: Date;
  dueAt?: Date;
  lapses?: number;
  suspended?: boolean;
}

export interface TestsRepository {
  // catalogue
  listCollectionsActive(): Promise<CollectionListRow[]>;
  findCollectionDetail(id: string): Promise<CollectionDetailRow | null>;
  listActiveTests(): Promise<TestListRow[]>;
  findTestAccess(id: string): Promise<{ tier: string; isDemo: boolean; isActive: boolean } | null>;
  findTestDetail(id: string): Promise<TestDetailRow | null>;
  findActiveTestForStart(id: string): Promise<TestStartRow | null>;
  // users
  findUserAccess(
    userId: string,
  ): Promise<{ isPremium: boolean; role: string; telegramId?: string; language?: string } | null>;
  // attempts
  findOpenAttempt(userId: string, testId: string, kind: string): Promise<TestsAttemptRow | null>;
  createAttempt(data: {
    userId: string;
    testId: string | null;
    kind: string;
    status: string;
    meta: string;
  }): Promise<TestsAttemptRow>;
  findOpenAttemptsWithTest(userId: string): Promise<OpenAttemptRow[]>;
  findAttempt(id: string): Promise<TestsAttemptRow | null>;
  findAttemptOwner(id: string): Promise<{ userId: string } | null>;
  findAttemptForAnswer(id: string): Promise<AttemptForAnswerRow | null>;
  findAttemptForFinish(id: string): Promise<AttemptForFinishRow | null>;
  findAttemptForReview(id: string): Promise<AttemptForReviewRow | null>;
  findAttemptForShare(id: string): Promise<AttemptForShareRow | null>;
  findPreviousCompleted(input: {
    userId: string;
    testId: string;
    beforeStartedAt: Date;
    excludeId: string;
    excludedKinds: string[];
  }): Promise<{ percentage: number } | null>;
  listRecentAttempts(userId: string): Promise<RecentAttemptRow[]>;
  finalizeAttempt(
    id: string,
    data: { finishedAt: Date; score: number; percentage: number },
  ): Promise<void>;
  countRealCompletedAttempts(userId: string): Promise<number>;
  // answers
  findAnswerLog(attemptId: string, questionId: string): Promise<AnswerLogRow | null>;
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
  listAnswerLogsForAttempt(attemptId: string): Promise<AnswerLogRow[]>;
  listCompletedAnswerLogs(
    userId: string,
  ): Promise<{ questionId: string; isCorrect: boolean; answeredAt: Date }[]>;
  findOption(input: {
    optionId: string;
    questionId: string;
    testId: string | null;
  }): Promise<{ id: string; isCorrect: boolean } | null>;
  findQuestionExplanations(
    questionId: string,
  ): Promise<{ lang: string; explanation: string | null }[]>;
  findQuestionsByIds(ids: string[]): Promise<QuestionRow[]>;
  findQuestionsWithOptions(ids: string[]): Promise<QuestionRow[]>;
  // review queue
  countDueReviewItems(userId: string, now: Date): Promise<number>;
  countSuspendedReviewItems(userId: string): Promise<number>;
  findNextReviewDue(userId: string, now: Date): Promise<{ dueAt: Date } | null>;
  listDueReviewItems(userId: string, now: Date, take: number): Promise<ReviewItemRow[]>;
  upsertReviewItem(
    userId: string,
    questionId: string,
    enqueue: { stage: number; dueAt: Date },
  ): Promise<void>;
  findReviewItem(userId: string, questionId: string): Promise<ReviewItemRow | null>;
  deleteReviewItem(id: string): Promise<void>;
  updateReviewItem(id: string, data: ReviewItemUpdate): Promise<void>;
  // psycho prompt
  countPsychoSimulators(): Promise<number>;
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
