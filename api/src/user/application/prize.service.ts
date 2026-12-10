import { Inject, Injectable } from "@nestjs/common";
import {
  USER_ADMIN_NOTIFIER,
  USER_REPOSITORY,
  type UserAdminNotifier,
  type UserRepository,
} from "./user.repository";
import {
  blendedScore,
  previousTashkentWeek,
  tashkentWeek,
  type PrizeWeights,
  type WeekRange,
} from "../domain/weekly-scoring";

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
 * (idempotent cron), admin payout nazorati. Sof formula: domain/weekly-scoring.ts.
 * Cron va boot tetikleri presentation/prize-snapshot.job.ts da.
 */
@Injectable()
export class PrizeService {
  constructor(
    @Inject(USER_REPOSITORY) private readonly repo: UserRepository,
    @Inject(USER_ADMIN_NOTIFIER) private readonly notifier: UserAdminNotifier,
  ) {}

  async settings(): Promise<Settings> {
    return this.repo.findPrizeSettings();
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
    const refs = await this.repo.listReferralsOfReferrerInWeek(userId, week.start, week.end);
    let activeRefs = 0;
    for (const r of refs) {
      const cnt = await this.repo.countRealTests(r.referredId);
      if (cnt >= s.activeTests) activeRefs++;
    }
    // O'tgan real test (shu haftada, foiz >= passPercent) — SIFAT (grinding cap bilan cheklanadi).
    const testPasses = await this.repo.countPassedRealTestsInWeek(
      userId,
      week.start,
      week.end,
      s.passPercent,
    );
    const b = blendedScore(activeRefs, testPasses, this.weights(s));
    return { userId, score: b.score, refCapped: b.refCapped, testPoints: b.testPoints };
  }

  /** Haftalik candidate userlar: shu haftada referal QILGAN yoki test O'TGAN. */
  private async candidates(week: WeekRange, s: Settings): Promise<string[]> {
    const [refUsers, testUsers] = await Promise.all([
      this.repo.listReferrerIdsInWeek(week.start, week.end),
      this.repo.listPassedUserIdsInWeek(week.start, week.end, s.passPercent),
    ]);
    const set = new Set<string>();
    for (const r of refUsers) set.add(r.referrerId);
    for (const a of testUsers) set.add(a.userId);
    return [...set];
  }

  private async weeklyRanked(week: WeekRange, s: Settings, limit: number) {
    const ids = await this.candidates(week, s);
    const rows = await Promise.all(ids.map((id) => this.userWeekly(id, week, s)));
    const users = await this.repo.findUserNames(ids);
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
   * yoki boot) bir marta muzlatiladi; admin panelda tasdiqlanadi. Idempotentlik:
   * `@@unique([weekStart, rank])` + oldindan count tekshiruvi.
   * R15: the count check and the creates are separate writes (old code). Two runs at once
   * can both pass the check; the unique key then rejects the second create.
   */
  async snapshotIfDue(): Promise<{ created: boolean; week?: string; winners?: number }> {
    const s = await this.settings();
    const week = previousTashkentWeek(Date.now());
    if (week.end.getTime() >= Date.now()) return { created: false }; // hali tugamagan
    const existing = await this.repo.countWinnersForWeek(week.start);
    if (existing > 0) return { created: false }; // allaqachon snapshot qilingan
    const ranked = await this.weeklyRanked(week, s, 3);
    if (ranked.length === 0) return { created: false };
    for (const r of ranked) {
      await this.repo.createWinner({
        weekStart: week.start,
        rank: r.rank,
        userId: r.userId,
        score: r.score,
        refCount: r.refCapped,
        testPoints: r.testPoints,
        prizeAmount: this.prizeFor(r.rank, s),
        status: "pending",
      });
    }
    const lines = ranked
      .map((r) => `${r.rank}. ${r.fullName} — ${r.score} ball (${r.refCapped} faol referal)`)
      .join("\n");
    await this.notifier.notify(
      `🏆 <b>Haftalik g'oliblar</b> (${week.start.toISOString().slice(0, 10)}):\n${lines}\n\n` +
        `Admin panel → G'oliblar: firibgarlikni tekshirib, pul o'tkazing va "to'landi" belgilang.`,
    );
    return { created: true, week: week.start.toISOString(), winners: ranked.length };
  }

  // ─────────────── Admin ───────────────
  async adminWinners(limit = 60) {
    const rows = await this.repo.listWinners(limit);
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
    await this.repo.updateWinner(id, {
      status,
      note: note ?? null,
      paidAt: status === "paid" ? new Date() : null,
    });
    return { id, status };
  }

  async updateSettings(dto: Partial<Settings>): Promise<Settings> {
    const clean: Partial<Settings> = {};
    for (const k of SETTINGS_KEYS) {
      if (dto[k] !== undefined) (clean as Record<string, unknown>)[k] = dto[k];
    }
    return this.repo.updatePrizeSettings(clean);
  }
}
