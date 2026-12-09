/**
 * Port of the live feature (live tests, sessions, participants, answers, duels, the matchmaking queue).
 * The Prisma adapter is bound in live.module.ts. A second token checks the socket JWT (the adapter uses @nestjs/jwt).
 * Results with includes are the adapter's Prisma rows; the services read the fields they need.
 */
export const LIVE_REPOSITORY = Symbol("LIVE_REPOSITORY");
export const LIVE_TOKENS = Symbol("LIVE_TOKENS");

export interface LiveSessionRow {
  id: string;
  liveTestId: string;
  status: string;
  createdAt: Date;
  finishedAt: Date | null;
}

export interface LiveParticipantRow {
  id: string;
  sessionId: string;
  userId: string;
  score: number;
  isCompleted: boolean;
  questionStartedAt: Date | null;
}

export interface DuelRow {
  id: string;
  user1Id: string;
  user2Id: string | null;
  questionIds: string;
  status: string;
  score1: number;
  score2: number;
  finishedAt: Date | null;
  startedAt: Date;
}

export interface DuelQueueRow {
  id: string;
  userId: string;
  lang: string;
  matchedDuelId: string | null;
  createdAt: Date;
}

export interface LiveTestBase {
  id: string;
  questionIds: string | null;
  scheduledTime: Date | null;
  timeLimitMinutes: number;
  basePoints: number;
  perQuestionSeconds: number | null;
  tier: string;
  isPremium: boolean;
  isActive: boolean;
}

export interface LiveTestWithTranslations extends LiveTestBase {
  translations: { lang: string; name: string; description: string | null }[];
}

export interface QuestionPlayRow {
  id: string;
  type: string;
  points: number;
  translations: { lang: string; content: string }[];
  options: { id: string; order: number; translations: { lang: string; text: string }[] }[];
}

export interface QuestionAnswerRow {
  id: string;
  type: string;
  options: { id: string; isCorrect: boolean }[];
}

export type AnswerOutcome =
  | { kind: "ok"; score: number }
  | { kind: "duplicate"; prevIsCorrect: boolean | null; score: number };

export type DuelAnswerOutcome =
  | { kind: "ok"; score1: number; score2: number }
  | { kind: "duplicate"; prevIsCorrect: boolean | null; score1: number; score2: number };

export type MatchOutcome = { kind: "matched"; duel: DuelRow } | { kind: "race" };

/** Write inputs of the live admin: the shapes the admin service builds; the adapter passes them to Prisma unchanged. */
export interface LiveTestCreateInput {
  scheduledTime: Date | null;
  questionIds: string;
  timeLimitMinutes: number;
  perQuestionSeconds: number | null;
  basePoints: number;
  tier: string;
  isPremium: boolean;
  translations: { create: { lang: string; name: string; description?: string }[] };
}

export interface LiveTestUpdateInput {
  scheduledTime?: Date | null;
  questionIds?: string;
  timeLimitMinutes?: number;
  perQuestionSeconds?: number | null;
  basePoints?: number;
  tier?: string;
  isPremium?: boolean;
  isActive?: boolean;
}

export interface LiveRepository {
  // ─── live tests ───
  listActiveLiveTests(): Promise<LiveTestWithTranslations[]>;
  findLiveTestWithTranslations(id: string): Promise<LiveTestWithTranslations | null>;
  findLiveTestForJoin(id: string): Promise<LiveTestBase | null>;
  findLiveTestNotDeleted(id: string): Promise<LiveTestBase | null>;
  listScheduledLiveTests(): Promise<
    { id: string; scheduledTime: Date | null; isActive: boolean; isDeleted: boolean }[]
  >;
  createLiveTest(data: LiveTestCreateInput): Promise<{ id: string }>;
  listAllLiveTests(): Promise<(LiveTestWithTranslations & { _count: { sessions: number } })[]>;
  findLiveTestById(id: string): Promise<LiveTestBase | null>;
  updateLiveTest(id: string, data: LiveTestUpdateInput): Promise<{ id: string }>;
  softDeleteLiveTest(id: string, now: Date): Promise<void>;

  // ─── questions ───
  listQuestionsForPlay(ids: string[]): Promise<QuestionPlayRow[]>;
  findQuestionForAnswer(questionId: string): Promise<QuestionAnswerRow | null>;
  listFallbackQuestionIds(take: number): Promise<{ id: string }[]>;

  // ─── sessions and participants ───
  findLatestSession(liveTestId: string): Promise<LiveSessionRow | null>;
  findOpenSession(liveTestId: string): Promise<LiveSessionRow | null>;
  countParticipants(sessionId: string): Promise<number>;
  createSession(liveTestId: string): Promise<LiveSessionRow>;
  findSessionById(id: string): Promise<LiveSessionRow | null>;
  findSessionWithTest(id: string): Promise<(LiveSessionRow & { liveTest: LiveTestBase }) | null>;
  markSessionFinished(id: string, now: Date): Promise<void>;
  listActiveSessionsWithLimit(): Promise<
    { id: string; createdAt: Date; liveTest: { timeLimitMinutes: number } }[]
  >;
  listSessionLeaderboardRows(
    sessionId: string,
  ): Promise<(LiveParticipantRow & { user: { fullName: string } })[]>;
  upsertParticipant(sessionId: string, userId: string): Promise<LiveParticipantRow>;
  findParticipant(sessionId: string, userId: string): Promise<LiveParticipantRow | null>;
  findParticipantById(id: string): Promise<LiveParticipantRow | null>;
  setQuestionStarted(id: string, at: Date): Promise<void>;
  markParticipantCompleted(id: string): Promise<LiveParticipantRow>;
  /** Live answer and score increment in one transaction; a repeat answer is reported as duplicate. */
  recordLiveAnswer(input: {
    sessionId: string;
    userId: string;
    questionId: string;
    optionId: string;
    isCorrect: boolean;
    participantId: string;
    delta: number;
  }): Promise<AnswerOutcome>;

  // ─── users ───
  findUserRole(userId: string): Promise<{ role: string } | null>;

  // ─── duels ───
  createBotDuel(input: { user1Id: string; questionIds: string; score2: number }): Promise<DuelRow>;
  /** Claims the waiting queue entry and creates the duel in one transaction; "race" when the entry was taken. */
  claimQueueAndCreateDuel(input: {
    user1Id: string;
    user2Id: string;
    questionIds: string;
  }): Promise<MatchOutcome>;
  findDuel(id: string): Promise<DuelRow | null>;
  findDuelWithUsers(id: string): Promise<
    | (DuelRow & {
        user1: { id: string; fullName: string };
        user2: { id: string; fullName: string } | null;
      })
    | null
  >;
  listFinishedDuelsForUser(
    userId: string,
    take: number,
  ): Promise<(DuelRow & { user1: { fullName: string }; user2: { fullName: string } | null })[]>;
  markDuelFinished(id: string, now: Date): Promise<void>;
  /** Duel answer and score increment in one transaction; a repeat answer is reported as duplicate. */
  recordDuelAnswer(input: {
    duelId: string;
    userId: string;
    questionId: string;
    optionId: string;
    isCorrect: boolean;
    field: "score1" | "score2";
    delta: number;
  }): Promise<DuelAnswerOutcome>;
  countDuelAnswersByUser(duelId: string): Promise<{ userId: string; _count: { _all: number } }[]>;
  findQuestionTranslationFirst(questionId: string): Promise<{ explanation: string | null } | null>;
  /** Finishes active duels that started before the cutoff; returns how many. */
  sweepZombieDuels(cutoff: Date, now: Date): Promise<number>;

  // ─── matchmaking queue ───
  deleteStaleQueueRows(cutoff: Date): Promise<number>;
  findQueueRow(userId: string): Promise<DuelQueueRow | null>;
  deleteQueueRow(userId: string): Promise<number>;
  findFirstOtherQueueRow(userId: string): Promise<DuelQueueRow | null>;
  createQueueRow(userId: string, lang: string): Promise<DuelQueueRow>;
}

export interface LiveTokens {
  /** Verifies a socket access token; throws when it is invalid or expired. */
  verify(token: string): { sub: string; role?: string };
}
