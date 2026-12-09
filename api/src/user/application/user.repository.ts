/**
 * Ports of the user feature (profile, referral, groups, engagement, path, prize, re-engagement).
 * Each method is one query of the old code; the adapter keeps the same filters, `take` and ordering.
 * Adapters return the rows as they come from the database; no mappers.
 */

export const USER_REPOSITORY = Symbol("USER_REPOSITORY");
export const USER_AVATAR_CACHE = Symbol("USER_AVATAR_CACHE");
export const USER_AVATAR_SOURCE = Symbol("USER_AVATAR_SOURCE");
export const USER_ADMIN_NOTIFIER = Symbol("USER_ADMIN_NOTIFIER");
export const REENGAGE_SENDER = Symbol("REENGAGE_SENDER");

export interface TranslationRow {
  lang: string;
  name?: string;
  title?: string;
  body?: string | null;
}

export interface ModuleRow {
  id: string;
  category: string;
  translations: TranslationRow[];
}

export interface MaterialRow {
  id: string;
  tier: string;
  isDemo: boolean;
  translations: TranslationRow[];
  _count: { topics: number };
}

export interface LessonRow {
  id: string;
  tier: string;
  translations: TranslationRow[];
}

export interface CourseRow {
  id: string;
  lessons: LessonRow[];
}

export interface TestRow {
  id: string;
  tier: string;
  isDemo: boolean;
  passScore: number;
  translations: TranslationRow[];
}

export interface SimulatorRow {
  id: string;
  tier: string;
  isDemo: boolean;
  translations: TranslationRow[];
}

export interface AnswerLogRow {
  isCorrect: boolean;
  attempt: { test: { moduleId: string } | null };
}

export interface ScoreRow {
  userId: string;
  score: number;
}

export interface FinishRow {
  finishedAt: Date | null;
}

export interface GroupWithMembers {
  id: string;
  name: string;
  code: string;
  ownerId: string;
  members: { userId: string }[];
}

export interface PrizeSettingsRow {
  id: string;
  enabled: boolean;
  prize1: number;
  prize2: number;
  prize3: number;
  refWeight: number;
  testWeight: number;
  refCapWeekly: number;
  testCapWeekly: number;
  activeTests: number;
  passPercent: number;
  updatedAt: Date;
}

export interface WinnerRow {
  id: string;
  weekStart: Date;
  rank: number;
  userId: string;
  score: number;
  refCount: number;
  testPoints: number;
  prizeAmount: number;
  status: string;
  note: string | null;
  paidAt: Date | null;
  user: { fullName: string; telegramId: string; username: string | null };
}

export interface WinnerInput {
  weekStart: Date;
  rank: number;
  userId: string;
  score: number;
  refCount: number;
  testPoints: number;
  prizeAmount: number;
  status: "pending";
}

export interface ReengageMessage {
  telegramId: string;
  reason: string;
  text: string;
}

export interface ReengageSender {
  send(message: ReengageMessage): Promise<{ ok: boolean; errorCode?: number }>;
}

export interface UserAvatar {
  mime: string;
  data: Buffer;
}

export interface UserAvatarCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

export interface UserAvatarSource {
  fetch(telegramId: string): Promise<UserAvatar | null>;
}

export interface UserAdminNotifier {
  notify(text: string): Promise<void>;
}

export interface UserRepository {
  // ── users ──
  findUserTelegramId(userId: string): Promise<{ telegramId: string } | null>;
  findUserById(userId: string): Promise<{ id: string } | null>;
  findUserCreatedAt(userId: string): Promise<{ createdAt: Date } | null>;
  findUserAccess(userId: string): Promise<{ isPremium: boolean; role: string } | null>;
  findUserNames(userIds: string[]): Promise<{ id: string; fullName: string }[]>;
  countUsers(): Promise<number>;
  findUserExamDate(userId: string): Promise<{ examDate: Date | null } | null>;
  updateUserExamDate(userId: string, examDate: Date | null): Promise<{ examDate: Date | null }>;
  findUserOptOut(userId: string): Promise<{ notifyOptOut: boolean } | null>;
  updateUserOptOut(userId: string, notifyOptOut: boolean): Promise<{ notifyOptOut: boolean }>;
  setUserOptOut(userId: string): Promise<void>;
  setUserPremium(userId: string): Promise<void>;
  findBonusFreezes(userId: string): Promise<{ bonusFreezes: number } | null>;
  incrementBonusFreezes(userId: string, n: number): Promise<void>;
  findReengageCandidates(since: Date): Promise<
    { id: string; telegramId: string; language: string }[]
  >;
  setLastReengageAt(userId: string, at: Date): Promise<void>;

  // ── referral and subscriptions ──
  countReferrals(referrerId: string): Promise<number>;
  findReferralByReferred(referredId: string): Promise<{ referredId: string } | null>;
  createReferral(referrerId: string, referredId: string, reward: number): Promise<void>;
  findActiveSubscription(
    userId: string,
    now: Date,
  ): Promise<{ id: string; expiresAt: Date } | null>;
  updateSubscriptionExpiry(id: string, expiresAt: Date): Promise<void>;
  createSubscription(userId: string, startedAt: Date, expiresAt: Date): Promise<void>;

  // ── attempts, duels, streak ──
  listRankScores(since: Date | null): Promise<ScoreRow[]>;
  listRankScoresFor(userIds: string[]): Promise<ScoreRow[]>;
  listRecentAttemptFinishes(userId: string, take: number): Promise<FinishRow[]>;
  listRecentClassicSimFinishes(userId: string, take: number): Promise<FinishRow[]>;
  listRecentLessonFinishes(userId: string, take: number): Promise<FinishRow[]>;
  listRecentDuelFinishes(userId: string, take: number): Promise<FinishRow[]>;
  listAttemptFinishesSince(userId: string, since: Date): Promise<FinishRow[]>;
  listSimulatorFinishesSince(userId: string, since: Date): Promise<FinishRow[]>;
  listLessonFinishesSince(userId: string, since: Date): Promise<FinishRow[]>;
  listFreezeDays(userId: string): Promise<{ day: string }[]>;
  listFreezeDaysFrom(userId: string, dayFrom: string): Promise<{ day: string }[]>;
  countRealTestsSince(userId: string, since: Date): Promise<number>;
  countRealTests(userId: string): Promise<number>;
  countRealTestsOnDay(userId: string, dayStart: Date): Promise<number>;
  listRealAttemptStats(userId: string): Promise<{ percentage: number; status: string }[]>;
  countClassicSims(userId: string): Promise<number>;
  countLessons(userId: string): Promise<number>;
  countCertificates(userId: string): Promise<number>;
  listRealAnswerLogs(userId: string): Promise<AnswerLogRow[]>;
  countAnswersSince(userId: string, since: Date): Promise<number>;
  countReviewAnswersSince(userId: string, since: Date): Promise<number>;
  countDueReviewItems(userId: string, now: Date): Promise<number>;

  // ── engagement ──
  findQuestClaim(userId: string, day: string): Promise<{ day: string } | null>;
  listQuestClaimDays(userId: string, take: number): Promise<{ day: string }[]>;
  createQuestClaim(userId: string, day: string): Promise<void>;
  countWeeklyFreezes(userId: string, dayFrom: string): Promise<number>;
  findFreezeUse(userId: string, day: string): Promise<{ day: string } | null>;
  recordFreezeUse(userId: string, day: string, source: "weekly" | "bonus"): Promise<void>;

  // ── groups ──
  findGroupByCode(code: string): Promise<{ id: string } | null>;
  findGroupByCodeWithCount(
    code: string,
  ): Promise<{ id: string; name: string; code: string; _count: { members: number } } | null>;
  createGroup(
    name: string,
    code: string,
    ownerId: string,
  ): Promise<{ id: string; name: string; code: string }>;
  findGroupMember(groupId: string, userId: string): Promise<{ userId: string } | null>;
  addGroupMember(groupId: string, userId: string): Promise<void>;
  findGroupById(groupId: string): Promise<{ id: string; name: string; code: string; ownerId: string } | null>;
  removeGroupMember(groupId: string, userId: string): Promise<void>;
  findFirstGroupMembership(
    userId: string,
  ): Promise<{ group: { id: string; name: string; code: string; ownerId: string } } | null>;
  listGroupMembers(groupId: string): Promise<{ userId: string; user: { id: string; fullName: string } }[]>;
  listGroupsWithMembers(take: number): Promise<GroupWithMembers[]>;

  // ── path and weak topics ──
  findActiveModule(moduleId: string): Promise<ModuleRow | null>;
  findFirstModuleWithTests(): Promise<ModuleRow | null>;
  findModulesWithTranslations(moduleIds: string[]): Promise<ModuleRow[]>;
  countModulesWithTests(): Promise<number>;
  findFirstMaterialInCategory(category: string): Promise<MaterialRow | null>;
  findFirstCourseForModule(moduleId: string): Promise<CourseRow | null>;
  listTestsForModule(moduleId: string): Promise<TestRow[]>;
  findFirstActiveSimulator(): Promise<SimulatorRow | null>;
  listCompletedLessonIds(userId: string): Promise<{ lessonId: string }[]>;
  listCompletedTestBests(userId: string): Promise<{ testId: string | null; percentage: number }[]>;
  listCompletedSimulatorIds(userId: string): Promise<{ simulatorId: string }[]>;

  // ── re-engagement ──
  findSoonLiveTest(now: Date, until: Date): Promise<
    { translations: { lang: string; name: string }[] } | null
  >;

  // ── announcements ──
  listActiveAnnouncements(now: Date): Promise<{ id: string; translations: TranslationRow[] }[]>;

  // ── prize ──
  findPrizeSettings(): Promise<PrizeSettingsRow>;
  updatePrizeSettings(data: Record<string, unknown>): Promise<PrizeSettingsRow>;
  listReferralsOfReferrerInWeek(
    referrerId: string,
    start: Date,
    end: Date,
  ): Promise<{ referredId: string }[]>;
  countPassedRealTestsInWeek(
    userId: string,
    start: Date,
    end: Date,
    passPercent: number,
  ): Promise<number>;
  listReferrerIdsInWeek(start: Date, end: Date): Promise<{ referrerId: string }[]>;
  listPassedUserIdsInWeek(start: Date, end: Date, passPercent: number): Promise<{ userId: string }[]>;
  countWinnersForWeek(weekStart: Date): Promise<number>;
  createWinner(data: WinnerInput): Promise<void>;
  listWinners(take: number): Promise<WinnerRow[]>;
  updateWinner(
    id: string,
    data: { status: "paid" | "rejected"; note: string | null; paidAt: Date | null },
  ): Promise<void>;
}
