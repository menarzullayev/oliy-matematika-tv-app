import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { PRACTICE_KINDS } from "../../common/kinds";
import { extendByDays } from "../../shared/domain/subscription";
import { grantPremium } from "../../shared/infrastructure/premium-access";
import type {
  AnswerLogRow,
  ReferralClaim,
  CourseRow,
  FinishRow,
  GroupWithMembers,
  MaterialRow,
  ModuleRow,
  PrizeSettingsRow,
  ScoreRow,
  SimulatorRow,
  TestRow,
  UserRepository,
  WinnerInput,
  WinnerRow,
} from "../application/user.repository";

const NOT_PRACTICE = { notIn: [...PRACTICE_KINDS] };

/** Premium days from the current end date (no active subscription: from now). */
async function grantDays(tx: Prisma.TransactionClient, userId: string, days: number) {
  if (days <= 0) return;
  await grantPremium(tx, userId, {
    expiry: (current, now) =>
      new Date(extendByDays(current?.getTime() ?? null, days, now.getTime())),
  });
}

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ── users ──
  findUserTelegramId(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId }, select: { telegramId: true } });
  }
  findUserById(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  }
  findUserCreatedAt(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } });
  }
  findUserAccess(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { isPremium: true, role: true },
    });
  }
  findUserNames(userIds: string[]) {
    return this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, fullName: true },
    });
  }
  countUsers() {
    return this.prisma.user.count();
  }
  findUserExamDate(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId }, select: { examDate: true } });
  }
  updateUserExamDate(userId: string, examDate: Date | null) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { examDate },
      select: { examDate: true },
    });
  }
  findUserOptOut(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { notifyOptOut: true },
    });
  }
  updateUserOptOut(userId: string, notifyOptOut: boolean) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { notifyOptOut },
      select: { notifyOptOut: true },
    });
  }
  async setUserOptOut(userId: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { notifyOptOut: true } });
  }
  findBonusFreezes(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId }, select: { bonusFreezes: true } });
  }
  async incrementBonusFreezes(userId: string, n: number) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { bonusFreezes: { increment: n } },
    });
  }
  findReengageCandidates(since: Date) {
    return this.prisma.user.findMany({
      where: {
        isBlocked: false,
        notifyOptOut: false,
        OR: [{ lastReengageAt: null }, { lastReengageAt: { lt: since } }], // kuniga max 1
      },
      select: { id: true, telegramId: true, language: true },
    });
  }
  async setLastReengageAt(userId: string, at: Date) {
    await this.prisma.user.update({ where: { id: userId }, data: { lastReengageAt: at } });
  }

  // ── referral and subscriptions ──
  countReferrals(referrerId: string) {
    return this.prisma.referral.count({ where: { referrerId } });
  }
  claimReferral(claim: ReferralClaim): Promise<boolean> {
    const { referrerId, referredId, reward, referrerDays, referredDays } = claim;
    return this.prisma.$transaction(async (tx) => {
      // Har user faqat bir marta taklif qilinadi (referredId unique).
      if (await tx.referral.findUnique({ where: { referredId } })) return false;
      await tx.referral.create({ data: { referrerId, referredId, reward } });
      await grantDays(tx, referrerId, referrerDays);
      await grantDays(tx, referredId, referredDays);
      return true;
    });
  }

  // ── attempts, duels, streak ──
  listRankScores(since: Date | null): Promise<ScoreRow[]> {
    return this.prisma.attempt.findMany({
      where: {
        status: "completed",
        kind: NOT_PRACTICE, // [TF-4] mashq reytingga kirmaydi
        ...(since ? { finishedAt: { gte: since } } : {}),
      },
      select: { userId: true, score: true },
    });
  }
  listRankScoresFor(userIds: string[]): Promise<ScoreRow[]> {
    return this.prisma.attempt.findMany({
      where: { userId: { in: userIds }, status: "completed", kind: NOT_PRACTICE },
      select: { userId: true, score: true },
    });
  }
  listRecentAttemptFinishes(userId: string, take: number): Promise<FinishRow[]> {
    return this.prisma.attempt.findMany({
      where: { userId, status: "completed", finishedAt: { not: null } },
      select: { finishedAt: true },
      orderBy: { finishedAt: "desc" },
      take,
    });
  }
  listRecentClassicSimFinishes(userId: string, take: number): Promise<FinishRow[]> {
    // [psycho] Arxetip profil (mode=psycho) faoliyat/streakka KIRMAYDI.
    return this.prisma.simulatorAttempt.findMany({
      where: {
        userId,
        status: "completed",
        finishedAt: { not: null },
        simulator: { mode: "sim" },
      },
      select: { finishedAt: true },
      orderBy: { finishedAt: "desc" },
      take,
    });
  }
  listRecentLessonFinishes(userId: string, take: number): Promise<FinishRow[]> {
    return this.prisma.lessonAttempt.findMany({
      where: { userId, status: "completed", finishedAt: { not: null } },
      select: { finishedAt: true },
      orderBy: { finishedAt: "desc" },
      take,
    });
  }
  listRecentDuelFinishes(userId: string, take: number): Promise<FinishRow[]> {
    // [P7] Faqat REAL 1v1 duel (user2Id != null) kuni streak faoliyatiga kiradi.
    return this.prisma.duel.findMany({
      where: {
        status: "finished",
        finishedAt: { not: null },
        user2Id: { not: null },
        OR: [{ user1Id: userId }, { user2Id: userId }],
      },
      select: { finishedAt: true },
      orderBy: { finishedAt: "desc" },
      take,
    });
  }
  listAttemptFinishesSince(userId: string, since: Date): Promise<FinishRow[]> {
    return this.prisma.attempt.findMany({
      where: { userId, status: "completed", finishedAt: { gte: since } },
      select: { finishedAt: true },
    });
  }
  listSimulatorFinishesSince(userId: string, since: Date): Promise<FinishRow[]> {
    return this.prisma.simulatorAttempt.findMany({
      where: { userId, status: "completed", finishedAt: { gte: since } },
      select: { finishedAt: true },
    });
  }
  listLessonFinishesSince(userId: string, since: Date): Promise<FinishRow[]> {
    return this.prisma.lessonAttempt.findMany({
      where: { userId, status: "completed", finishedAt: { gte: since } },
      select: { finishedAt: true },
    });
  }
  listFreezeDays(userId: string) {
    return this.prisma.streakFreezeUse.findMany({ where: { userId }, select: { day: true } });
  }
  listFreezeDaysFrom(userId: string, dayFrom: string) {
    return this.prisma.streakFreezeUse.findMany({
      where: { userId, day: { gte: dayFrom } },
      select: { day: true },
    });
  }
  countRealTestsSince(userId: string, since: Date) {
    return this.prisma.attempt.count({
      where: { userId, status: "completed", kind: NOT_PRACTICE, finishedAt: { gte: since } },
    });
  }
  countRealTests(userId: string) {
    return this.prisma.attempt.count({
      where: { userId, status: "completed", kind: NOT_PRACTICE },
    });
  }
  listRealAttemptStats(userId: string) {
    return this.prisma.attempt.findMany({
      where: { userId, kind: NOT_PRACTICE },
      select: { percentage: true, status: true },
    });
  }
  countClassicSims(userId: string) {
    // [psycho] Faqat klassik simulyator profil statistikasiga kiradi.
    return this.prisma.simulatorAttempt.count({
      where: { userId, status: "completed", simulator: { mode: "sim" } },
    });
  }
  countLessons(userId: string) {
    return this.prisma.lessonAttempt.count({ where: { userId, status: "completed" } });
  }
  countCertificates(userId: string) {
    return this.prisma.certificate.count({ where: { userId, isDeleted: false } });
  }
  listRealAnswerLogs(userId: string): Promise<AnswerLogRow[]> {
    return this.prisma.answerLog.findMany({
      where: { attempt: { userId, kind: NOT_PRACTICE } }, // [TF-4] readiness — imtihon signali
      select: {
        isCorrect: true,
        attempt: { select: { test: { select: { moduleId: true } } } },
      },
    });
  }
  countAnswersSince(userId: string, since: Date) {
    return this.prisma.answerLog.count({
      where: { attempt: { userId }, answeredAt: { gte: since } },
    });
  }
  countReviewAnswersSince(userId: string, since: Date) {
    return this.prisma.answerLog.count({
      where: { attempt: { userId, kind: "review" }, answeredAt: { gte: since } },
    });
  }
  countDueReviewItems(userId: string, now: Date) {
    return this.prisma.reviewItem.count({
      where: { userId, suspended: false, dueAt: { lte: now } },
    });
  }

  // ── engagement ──
  findQuestClaim(userId: string, day: string) {
    return this.prisma.dailyQuestClaim.findUnique({
      where: { userId_day: { userId, day } },
    });
  }
  listQuestClaimDays(userId: string, take: number) {
    return this.prisma.dailyQuestClaim.findMany({
      where: { userId },
      orderBy: { day: "desc" },
      take,
      select: { day: true },
    });
  }
  async createQuestClaim(userId: string, day: string) {
    await this.prisma.dailyQuestClaim.create({ data: { userId, day } });
  }
  countWeeklyFreezes(userId: string, dayFrom: string) {
    return this.prisma.streakFreezeUse.count({
      where: { userId, source: "weekly", day: { gte: dayFrom } },
    });
  }
  findFreezeUse(userId: string, day: string) {
    return this.prisma.streakFreezeUse.findUnique({
      where: { userId_day: { userId, day } },
    });
  }
  async recordFreezeUse(userId: string, day: string, source: "weekly" | "bonus") {
    // [shape A] create + bonus decrement in one transaction.
    await this.prisma.$transaction(async (tx) => {
      await tx.streakFreezeUse.create({ data: { userId, day, source } });
      if (source === "bonus") {
        await tx.user.update({ where: { id: userId }, data: { bonusFreezes: { decrement: 1 } } });
      }
    });
  }

  // ── groups ──
  findGroupByCode(code: string) {
    return this.prisma.group.findUnique({ where: { code } });
  }
  findGroupByCodeWithCount(code: string) {
    return this.prisma.group.findUnique({
      where: { code },
      include: { _count: { select: { members: true } } },
    });
  }
  createGroup(name: string, code: string, ownerId: string) {
    return this.prisma.group.create({
      data: { name, code, ownerId, members: { create: { userId: ownerId } } },
    });
  }
  findGroupMember(groupId: string, userId: string) {
    return this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId } },
    });
  }
  async addGroupMember(groupId: string, userId: string) {
    await this.prisma.groupMember.create({ data: { groupId, userId } });
  }
  findGroupById(groupId: string) {
    return this.prisma.group.findUnique({ where: { id: groupId } });
  }
  async removeGroupMember(groupId: string, userId: string) {
    await this.prisma.groupMember.deleteMany({ where: { groupId, userId } });
  }
  findFirstGroupMembership(userId: string) {
    return this.prisma.groupMember.findFirst({
      where: { userId },
      include: { group: true },
      orderBy: { joinedAt: "asc" },
    });
  }
  listGroupMembers(groupId: string) {
    return this.prisma.groupMember.findMany({
      where: { groupId },
      include: { user: { select: { id: true, fullName: true } } },
    });
  }
  listGroupsWithMembers(take: number): Promise<GroupWithMembers[]> {
    return this.prisma.group.findMany({
      include: { members: { select: { userId: true } } },
      take,
    });
  }

  // ── path and weak topics ──
  findActiveModule(moduleId: string): Promise<ModuleRow | null> {
    return this.prisma.module.findFirst({
      where: { id: moduleId, isDeleted: false, isActive: true },
      include: { translations: true },
    });
  }
  findFirstModuleWithTests(): Promise<ModuleRow | null> {
    return this.prisma.module.findFirst({
      where: {
        isDeleted: false,
        isActive: true,
        tests: { some: { isDeleted: false, isActive: true } },
      },
      include: { translations: true },
      orderBy: { order: "asc" },
    });
  }
  findModulesWithTranslations(moduleIds: string[]): Promise<ModuleRow[]> {
    return this.prisma.module.findMany({
      where: { id: { in: moduleIds } },
      include: { translations: true },
    });
  }
  countModulesWithTests() {
    return this.prisma.module.count({
      where: {
        isDeleted: false,
        isActive: true,
        tests: { some: { isDeleted: false, isActive: true } },
      },
    });
  }
  async findFirstMaterialInCategory(category: string): Promise<MaterialRow | null> {
    // MaterialModule Module'ga bog'lanmagan — kategoriya bo'yicha moslashtiriladi
    const rows = await this.prisma.materialModule.findMany({
      where: { isDeleted: false, isActive: true, category },
      include: { translations: true, _count: { select: { topics: true } } },
      orderBy: { order: "asc" },
      take: 1,
    });
    return rows[0] ?? null;
  }
  async findFirstCourseForModule(moduleId: string): Promise<CourseRow | null> {
    const rows = await this.prisma.course.findMany({
      where: { isDeleted: false, isActive: true, moduleId },
      include: {
        translations: true,
        lessons: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
      orderBy: { createdAt: "asc" },
      take: 1,
    });
    return rows[0] ?? null;
  }
  listTestsForModule(moduleId: string): Promise<TestRow[]> {
    return this.prisma.test.findMany({
      where: { isDeleted: false, isActive: true, moduleId },
      include: { translations: true },
      orderBy: { createdAt: "asc" },
      take: 3,
    });
  }
  async findFirstActiveSimulator(): Promise<SimulatorRow | null> {
    const rows = await this.prisma.simulator.findMany({
      where: { isDeleted: false, isActive: true },
      include: { translations: true },
      orderBy: { createdAt: "asc" },
      take: 1,
    });
    return rows[0] ?? null;
  }
  listCompletedLessonIds(userId: string) {
    return this.prisma.lessonAttempt.findMany({
      where: { userId, status: "completed" },
      select: { lessonId: true },
    });
  }
  listCompletedTestBests(userId: string) {
    return this.prisma.attempt.findMany({
      where: {
        userId,
        status: "completed",
        kind: NOT_PRACTICE,
        testId: { not: null },
      },
      select: { testId: true, percentage: true },
    });
  }
  listCompletedSimulatorIds(userId: string) {
    return this.prisma.simulatorAttempt.findMany({
      where: { userId, status: "completed" },
      select: { simulatorId: true },
    });
  }

  // ── re-engagement ──
  findSoonLiveTest(now: Date, until: Date) {
    return this.prisma.liveTest.findFirst({
      where: {
        isDeleted: false,
        isActive: true,
        scheduledTime: { gte: now, lte: until },
      },
      include: { translations: true },
    });
  }

  // ── announcements ──
  listActiveAnnouncements(now: Date) {
    return this.prisma.announcement.findMany({
      where: {
        isDeleted: false,
        isActive: true,
        OR: [{ startsAt: null }, { startsAt: { lte: now } }],
        AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] }],
      },
      include: { translations: true },
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
      take: 5,
    });
  }

  // ── prize ──
  findPrizeSettings(): Promise<PrizeSettingsRow> {
    return this.prisma.prizeSettings.upsert({
      where: { id: "singleton" },
      update: {},
      create: { id: "singleton" },
    });
  }
  updatePrizeSettings(data: Record<string, unknown>): Promise<PrizeSettingsRow> {
    return this.prisma.prizeSettings.upsert({
      where: { id: "singleton" },
      update: data,
      create: { id: "singleton", ...data },
    });
  }
  listReferralsOfReferrerInWeek(referrerId: string, start: Date, end: Date) {
    return this.prisma.referral.findMany({
      where: { referrerId, createdAt: { gte: start, lte: end } },
      select: { referredId: true },
    });
  }
  countPassedRealTestsInWeek(userId: string, start: Date, end: Date, passPercent: number) {
    return this.prisma.attempt.count({
      where: {
        userId,
        status: "completed",
        kind: NOT_PRACTICE,
        finishedAt: { gte: start, lte: end },
        percentage: { gte: passPercent },
      },
    });
  }
  listReferrerIdsInWeek(start: Date, end: Date) {
    return this.prisma.referral.findMany({
      where: { createdAt: { gte: start, lte: end } },
      select: { referrerId: true },
      distinct: ["referrerId"],
    });
  }
  listPassedUserIdsInWeek(start: Date, end: Date, passPercent: number) {
    return this.prisma.attempt.findMany({
      where: {
        status: "completed",
        kind: NOT_PRACTICE,
        finishedAt: { gte: start, lte: end },
        percentage: { gte: passPercent },
      },
      select: { userId: true },
      distinct: ["userId"],
    });
  }
  countWinnersForWeek(weekStart: Date) {
    return this.prisma.weeklyWinner.count({ where: { weekStart } });
  }
  async createWinner(data: WinnerInput) {
    await this.prisma.weeklyWinner.create({ data });
  }
  listWinners(take: number): Promise<WinnerRow[]> {
    return this.prisma.weeklyWinner.findMany({
      orderBy: [{ weekStart: "desc" }, { rank: "asc" }],
      take,
      include: { user: { select: { fullName: true, telegramId: true, username: true } } },
    });
  }
  async updateWinner(
    id: string,
    data: { status: "paid" | "rejected"; note: string | null; paidAt: Date | null },
  ) {
    await this.prisma.weeklyWinner.update({ where: { id }, data });
  }
}
