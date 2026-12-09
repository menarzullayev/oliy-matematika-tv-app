import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { PRACTICE_KINDS } from "../common/kinds";

/**
 * [№15/№20/№23] Kunlik questlar, streak-freeze va faollik kalendari.
 * Halollik: barcha ko'rsatkichlar REAL DB faoliyatidan; muzlatilgan kun kalendarda
 * OCHIQ belgilanadi ("freeze"), soxta "bajarilgan" ko'rinishi berilmaydi.
 */

const NOT_PRACTICE = { notIn: [...PRACTICE_KINDS] };
const DAY_MS = 24 * 3600_000;
const utcDay = (d: Date) => d.toISOString().slice(0, 10);
const startOfUtcDay = (d = new Date()) => {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
};

/** [№20] Haftada 1 bepul freeze; [№23] 7-kunlik quest seriyasi qo'shimcha beradi. */
const WEEKLY_FREEZES = 1;
/** [№23] Progressiv mukofot: shuncha ketma-ket quest-kun → +1 bonus freeze. */
const STREAK_REWARD_DAYS = 7;

export interface Quest {
  key: string;
  target: number;
  progress: number;
  done: boolean;
}

@Injectable()
export class EngagementService {
  constructor(private readonly prisma: PrismaService) {}

  /** [№15] Bugungi 3 quest — server-verified, real faoliyatdan. */
  async quests(userId: string) {
    const since = startOfUtcDay();
    const [attempts, answerLogs, reviewDone, claim] = await Promise.all([
      this.prisma.attempt.count({
        where: { userId, status: "completed", kind: NOT_PRACTICE, finishedAt: { gte: since } },
      }),
      this.prisma.answerLog.count({
        where: { attempt: { userId }, answeredAt: { gte: since } },
      }),
      this.prisma.answerLog.count({
        where: { attempt: { userId, kind: "review" }, answeredAt: { gte: since } },
      }),
      this.prisma.dailyQuestClaim.findUnique({
        where: { userId_day: { userId, day: utcDay(new Date()) } },
      }),
    ]);
    const list: Quest[] = [
      { key: "finish_test", target: 1, progress: attempts, done: attempts >= 1 },
      { key: "answer_10", target: 10, progress: answerLogs, done: answerLogs >= 10 },
      { key: "review_5", target: 5, progress: reviewDone, done: reviewDone >= 5 },
    ];
    const allDone = list.every((q) => q.done);
    const streak = await this.questStreak(userId);
    return {
      quests: list,
      allDone,
      claimed: !!claim,
      claimable: allDone && !claim,
      streak, // [№23] ketma-ket quest-kunlar
      rewardIn: Math.max(0, STREAK_REWARD_DAYS - (streak % STREAK_REWARD_DAYS)),
      rewardDays: STREAK_REWARD_DAYS,
    };
  }

  /** [№23] Ketma-ket quest-claim kunlari (bugun hali claim qilinmagan bo'lsa kechadan). */
  private async questStreak(userId: string): Promise<number> {
    const claims = await this.prisma.dailyQuestClaim.findMany({
      where: { userId },
      orderBy: { day: "desc" },
      take: 400,
      select: { day: true },
    });
    const days = new Set(claims.map((c) => c.day));
    const cursor = startOfUtcDay();
    if (!days.has(utcDay(cursor))) cursor.setUTCDate(cursor.getUTCDate() - 1);
    let n = 0;
    while (days.has(utcDay(cursor))) {
      n++;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    return n;
  }

  /**
   * [№15] Kunlik questlarni claim qilish — server QAYTA tekshiradi (client so'zi emas).
   * [№23] Har STREAK_REWARD_DAYS ketma-ket kunda +1 bonus freeze.
   */
  async claimQuests(userId: string) {
    const state = await this.quests(userId);
    if (state.claimed) throw new BadRequestException("Bugun allaqachon olingan");
    if (!state.allDone) throw new BadRequestException("Barcha vazifalar bajarilmagan");
    await this.prisma.dailyQuestClaim.create({ data: { userId, day: utcDay(new Date()) } });
    const streak = await this.questStreak(userId);
    let bonusFreeze = false;
    if (streak > 0 && streak % STREAK_REWARD_DAYS === 0) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { bonusFreezes: { increment: 1 } },
      });
      bonusFreeze = true;
    }
    return { claimed: true, streak, bonusFreeze };
  }

  /** Foydalanuvchining faoliyat kunlari to'plami (test/sim/dars) — kalendar va streak uchun. */
  private async activityDays(userId: string, sinceDays: number): Promise<Map<string, number>> {
    const since = new Date(Date.now() - sinceDays * DAY_MS);
    const [a, s, l] = await Promise.all([
      this.prisma.attempt.findMany({
        where: { userId, status: "completed", finishedAt: { gte: since } },
        select: { finishedAt: true },
      }),
      this.prisma.simulatorAttempt.findMany({
        where: { userId, status: "completed", finishedAt: { gte: since } },
        select: { finishedAt: true },
      }),
      this.prisma.lessonAttempt.findMany({
        where: { userId, status: "completed", finishedAt: { gte: since } },
        select: { finishedAt: true },
      }),
    ]);
    const counts = new Map<string, number>();
    for (const row of [...a, ...s, ...l]) {
      if (!row.finishedAt) continue;
      const d = utcDay(row.finishedAt);
      counts.set(d, (counts.get(d) ?? 0) + 1);
    }
    return counts;
  }

  /** [№20] Shu hafta ishlatilgan bepul freeze soni (ISO hafta: dushanbadan). */
  private weekStart(): Date {
    const d = startOfUtcDay();
    const dow = (d.getUTCDay() + 6) % 7; // Mon=0
    d.setUTCDate(d.getUTCDate() - dow);
    return d;
  }

  /** [№20] Freeze holati: qolgan bepul + bonus. */
  async freezeStatus(userId: string) {
    const [usedThisWeek, user] = await Promise.all([
      this.prisma.streakFreezeUse.count({
        where: { userId, source: "weekly", day: { gte: utcDay(this.weekStart()) } },
      }),
      this.prisma.user.findUnique({ where: { id: userId }, select: { bonusFreezes: true } }),
    ]);
    return {
      weeklyLeft: Math.max(0, WEEKLY_FREEZES - usedThisWeek),
      bonus: user?.bonusFreezes ?? 0,
    };
  }

  /**
   * [№20] Kechagi bo'shliqni muzlatish — faqat KECHA faoliyat bo'lmagan bo'lsa
   * va bugun hali muzlatilmagan bo'lsa. Muzlatilgan kun kalendarda OCHIQ ko'rinadi.
   */
  async useFreeze(userId: string) {
    const yesterday = startOfUtcDay();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const day = utcDay(yesterday);

    const acts = await this.activityDays(userId, 3);
    if (acts.has(day))
      throw new BadRequestException("Kecha faoliyat bo'lgan — muzlatish shart emas");
    const exists = await this.prisma.streakFreezeUse.findUnique({
      where: { userId_day: { userId, day } },
    });
    if (exists) throw new BadRequestException("Bu kun allaqachon muzlatilgan");

    const st = await this.freezeStatus(userId);
    let source: "weekly" | "bonus";
    if (st.weeklyLeft > 0) source = "weekly";
    else if (st.bonus > 0) source = "bonus";
    else throw new BadRequestException("Muzlatish imkoniyati tugagan");

    await this.prisma.$transaction(async (tx) => {
      await tx.streakFreezeUse.create({ data: { userId, day, source } });
      if (source === "bonus") {
        await tx.user.update({ where: { id: userId }, data: { bonusFreezes: { decrement: 1 } } });
      }
    });
    return { frozen: day, source };
  }

  /**
   * [№23] Faollik kalendari (heatmap) — oxirgi N kun: har kun uchun faoliyat soni,
   * muzlatilgan kunlar ochiq `frozen: true` bilan (soxta "bajarilgan" emas).
   */
  async calendar(userId: string, days = 84) {
    const [acts, freezes] = await Promise.all([
      this.activityDays(userId, days),
      this.prisma.streakFreezeUse.findMany({
        where: { userId, day: { gte: utcDay(new Date(Date.now() - days * DAY_MS)) } },
        select: { day: true },
      }),
    ]);
    const frozen = new Set(freezes.map((f) => f.day));
    const start = startOfUtcDay(new Date(Date.now() - (days - 1) * DAY_MS));
    const out: { day: string; count: number; frozen: boolean }[] = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(start.getTime() + i * DAY_MS);
      const key = utcDay(d);
      out.push({ day: key, count: acts.get(key) ?? 0, frozen: frozen.has(key) });
    }
    return { days: out, activeDays: [...acts.keys()].length };
  }
}
