import { Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { PrismaService } from "../prisma/prisma.service";
import { PRACTICE_KINDS } from "../common/kinds";
import { notifyAdmin } from "../common/notify";
import {
  blendedScore,
  previousTashkentWeek,
  tashkentWeek,
  type PrizeWeights,
  type WeekRange,
} from "./weekly-scoring";

export interface Settings {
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
}

const SETTINGS_KEYS: (keyof Settings)[] = [
  "enabled",
  "prize1",
  "prize2",
  "prize3",
  "refWeight",
  "testWeight",
  "refCapWeekly",
  "testCapWeekly",
  "activeTests",
  "passPercent",
];

interface UserWeekly {
  userId: string;
  score: number;
  refCapped: number;
  testPoints: number;
}

/**
 * Haftalik mukofot xizmati — aralash ball (faol referal ustun + test sifati),
 * fraud-gated referal (do'st faol bo'lishi shart), Toshkent kalendar-hafta snapshot
 * (idempotent cron), admin payout nazorati. Sof formula: weekly-scoring.ts.
 */
@Injectable()
export class PrizeService implements OnModuleInit {
  private readonly logger = new Logger(PrizeService.name);

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    // Boot'da o'tkazib yuborilgan (deploy paytida tugagan) hafta snapshot'ini tekshiramiz.
    void this.snapshotIfDue().catch((e) =>
      this.logger.warn(`boot snapshot xato: ${(e as Error).message}`),
    );
  }

  async settings(): Promise<Settings> {
    return this.prisma.prizeSettings.upsert({
      where: { id: "singleton" },
      update: {},
      create: { id: "singleton" },
    });
  }

  private weights(s: Settings): PrizeWeights {
    return {
      refWeight: s.refWeight,
      testWeight: s.testWeight,
      refCapWeekly: s.refCapWeekly,
      testCapWeekly: s.testCapWeekly,
    };
  }

  private prizeFor(rank: number, s: Settings): number {
    return rank === 1 ? s.prize1 : rank === 2 ? s.prize2 : rank === 3 ? s.prize3 : 0;
  }

  /** Bitta user uchun haftalik ball: FAOL referal (fraud-gated) + o'tgan test. */
  private async userWeekly(userId: string, week: WeekRange, s: Settings): Promise<UserWeekly> {
    // Faol referal: shu haftada claim qilingan, do'sti >= activeTests real test yechgan.
    const refs = await this.prisma.referral.findMany({
      where: { referrerId: userId, createdAt: { gte: week.start, lte: week.end } },
      select: { referredId: true },
    });
    let activeRefs = 0;
    for (const r of refs) {
      const cnt = await this.prisma.attempt.count({
        where: { userId: r.referredId, status: "completed", kind: { notIn: [...PRACTICE_KINDS] } },
      });
      if (cnt >= s.activeTests) activeRefs++;
    }
    // O'tgan real test (shu haftada, foiz >= passPercent) — SIFAT (grinding cap bilan cheklanadi).
    const testPasses = await this.prisma.attempt.count({
      where: {
        userId,
        status: "completed",
        kind: { notIn: [...PRACTICE_KINDS] },
        finishedAt: { gte: week.start, lte: week.end },
        percentage: { gte: s.passPercent },
      },
    });
    const b = blendedScore(activeRefs, testPasses, this.weights(s));
    return { userId, score: b.score, refCapped: b.refCapped, testPoints: b.testPoints };
  }

  /** Haftalik candidate userlar: shu haftada referal QILGAN yoki test O'TGAN. */
  private async candidates(week: WeekRange, s: Settings): Promise<string[]> {
    const [refUsers, testUsers] = await Promise.all([
      this.prisma.referral.findMany({
        where: { createdAt: { gte: week.start, lte: week.end } },
        select: { referrerId: true },
        distinct: ["referrerId"],
      }),
      this.prisma.attempt.findMany({
        where: {
          status: "completed",
          kind: { notIn: [...PRACTICE_KINDS] },
          finishedAt: { gte: week.start, lte: week.end },
          percentage: { gte: s.passPercent },
        },
        select: { userId: true },
        distinct: ["userId"],
      }),
    ]);
    const set = new Set<string>();
    for (const r of refUsers) set.add(r.referrerId);
    for (const a of testUsers) set.add(a.userId);
    return [...set];
  }

  private async weeklyRanked(week: WeekRange, s: Settings, limit: number) {
    const ids = await this.candidates(week, s);
    const rows = await Promise.all(ids.map((id) => this.userWeekly(id, week, s)));
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, fullName: true },
    });
    const nameById = new Map(users.map((u) => [u.id, u.fullName]));
    return rows
      .filter((r) => r.score > 0)
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.userId < b.userId ? -1 : 1))
      .map((r, i) => ({ ...r, rank: i + 1, fullName: nameById.get(r.userId) ?? "User" }))
      .slice(0, limit);
  }

  /** Joriy (davom etayotgan) hafta reytingi + user o'rni + mukofotlar (Home/Reyting uchun). */
  async currentWeek(userId: string) {
    const s = await this.settings();
    const week = tashkentWeek(Date.now());
    const ranked = await this.weeklyRanked(week, s, 50);
    const me = ranked.find((r) => r.userId === userId);
    return {
      enabled: s.enabled,
      prizes: [s.prize1, s.prize2, s.prize3],
      weekStart: week.start,
      weekEnd: week.end,
      leaderboard: ranked.map((r) => ({
        rank: r.rank,
        userId: r.userId,
        fullName: r.fullName,
        score: r.score,
        refCount: r.refCapped,
        testPoints: r.testPoints,
      })),
      myRank: me?.rank ?? null,
      myScore: me?.score ?? 0,
    };
  }

  /**
   * Tugagan haftaning top-3 SNAPSHOT — idempotent. Yakshanba yakunlangach (30 daq cron
   * yoki boot) bir marta muzlatiladi; admin panelда tasdiqlanadi. Idempotentlik:
   * `@@unique([weekStart, rank])` + oldindan count tekshiruvi.
   */
  @Cron(CronExpression.EVERY_30_MINUTES, { name: "weekly-prize-snapshot" })
  async snapshotIfDue(): Promise<{ created: boolean; week?: string }> {
    const s = await this.settings();
    const week = previousTashkentWeek(Date.now());
    if (week.end.getTime() >= Date.now()) return { created: false }; // hali tugamagan
    const existing = await this.prisma.weeklyWinner.count({ where: { weekStart: week.start } });
    if (existing > 0) return { created: false }; // allaqachon snapshot qilingan
    const ranked = await this.weeklyRanked(week, s, 3);
    if (ranked.length === 0) return { created: false };
    for (const r of ranked) {
      await this.prisma.weeklyWinner.create({
        data: {
          weekStart: week.start,
          rank: r.rank,
          userId: r.userId,
          score: r.score,
          refCount: r.refCapped,
          testPoints: r.testPoints,
          prizeAmount: this.prizeFor(r.rank, s),
          status: "pending",
        },
      });
    }
    const lines = ranked
      .map((r) => `${r.rank}. ${r.fullName} — ${r.score} ball (${r.refCapped} faol referal)`)
      .join("\n");
    await notifyAdmin(
      `🏆 <b>Haftalik g'oliblar</b> (${week.start.toISOString().slice(0, 10)}):\n${lines}\n\n` +
        `Admin panel → G'oliblar: firibgarlikni tekshirib, pul o'tkazing va "to'landi" belgilang.`,
    );
    this.logger.log(`weekly snapshot: ${ranked.length} g'olib (hafta ${week.start.toISOString()})`);
    return { created: true, week: week.start.toISOString() };
  }

  // ─────────────── Admin ───────────────
  async adminWinners(limit = 60) {
    const rows = await this.prisma.weeklyWinner.findMany({
      orderBy: [{ weekStart: "desc" }, { rank: "asc" }],
      take: limit,
      include: { user: { select: { fullName: true, telegramId: true, username: true } } },
    });
    return rows.map((w) => ({
      id: w.id,
      weekStart: w.weekStart,
      rank: w.rank,
      fullName: w.user.fullName,
      telegramId: w.user.telegramId,
      username: w.user.username,
      score: w.score,
      refCount: w.refCount,
      testPoints: w.testPoints,
      prizeAmount: w.prizeAmount,
      status: w.status,
      note: w.note,
      paidAt: w.paidAt,
    }));
  }

  async markWinner(id: string, status: "paid" | "rejected", note?: string) {
    await this.prisma.weeklyWinner.update({
      where: { id },
      data: { status, note: note ?? null, paidAt: status === "paid" ? new Date() : null },
    });
    return { id, status };
  }

  async updateSettings(dto: Partial<Settings>): Promise<Settings> {
    const clean: Partial<Settings> = {};
    for (const k of SETTINGS_KEYS) {
      if (dto[k] !== undefined) (clean as Record<string, unknown>)[k] = dto[k];
    }
    return this.prisma.prizeSettings.upsert({
      where: { id: "singleton" },
      update: clean,
      create: { id: "singleton", ...clean },
    });
  }
}
