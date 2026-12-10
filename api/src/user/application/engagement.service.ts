import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import {
  DAY_MS,
  STREAK_REWARD_DAYS,
  WEEKLY_FREEZES,
  startOfUtcDay,
  utcDay,
} from "../domain/engagement-rules";
import { USER_REPOSITORY, type FinishRow, type UserRepository } from "./user.repository";

/**
 * [№15/№20/№23] Kunlik questlar, streak-freeze va faollik kalendari.
 * Halollik: barcha ko'rsatkichlar REAL DB faoliyatidan; muzlatilgan kun kalendarda
 * OCHIQ belgilanadi ("freeze"), soxta "bajarilgan" ko'rinishi berilmaydi.
 */

export interface Quest {
  key: string;
  target: number;
  progress: number;
  done: boolean;
}

@Injectable()
export class EngagementService {
  constructor(@Inject(USER_REPOSITORY) private readonly repo: UserRepository) {}

  /** [№15] Bugungi 3 quest — server-verified, real faoliyatdan. */
  async quests(userId: string) {
    const since = startOfUtcDay();
    const [attempts, answerLogs, reviewDone, claim] = await Promise.all([
      this.repo.countRealTestsSince(userId, since),
      this.repo.countAnswersSince(userId, since),
      this.repo.countReviewAnswersSince(userId, since),
      this.repo.findQuestClaim(userId, utcDay(new Date())),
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
    const claims = await this.repo.listQuestClaimDays(userId, 400);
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
    await this.repo.createQuestClaim(userId, utcDay(new Date()));
    const streak = await this.questStreak(userId);
    let bonusFreeze = false;
    if (streak > 0 && streak % STREAK_REWARD_DAYS === 0) {
      await this.repo.incrementBonusFreezes(userId, 1);
      bonusFreeze = true;
    }
    return { claimed: true, streak, bonusFreeze };
  }

  /** Foydalanuvchining faoliyat kunlari to'plami (test/sim/dars) — kalendar va streak uchun. */
  private async activityDays(userId: string, sinceDays: number): Promise<Map<string, number>> {
    const since = new Date(Date.now() - sinceDays * DAY_MS);
    const [a, s, l] = await Promise.all([
      this.repo.listAttemptFinishesSince(userId, since),
      this.repo.listSimulatorFinishesSince(userId, since),
      this.repo.listLessonFinishesSince(userId, since),
    ]);
    const counts = new Map<string, number>();
    const rows: FinishRow[] = [...a, ...s, ...l];
    for (const row of rows) {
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
      this.repo.countWeeklyFreezes(userId, utcDay(this.weekStart())),
      this.repo.findBonusFreezes(userId),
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
    const exists = await this.repo.findFreezeUse(userId, day);
    if (exists) throw new BadRequestException("Bu kun allaqachon muzlatilgan");

    // R13: the check (freezeStatus, findFreezeUse above) and the write are separate steps, not one
    // transaction; two parallel requests can both pass the check. The adapter's record is one transaction.
    const st = await this.freezeStatus(userId);
    let source: "weekly" | "bonus";
    if (st.weeklyLeft > 0) source = "weekly";
    else if (st.bonus > 0) source = "bonus";
    else throw new BadRequestException("Muzlatish imkoniyati tugagan");

    await this.repo.recordFreezeUse(userId, day, source);
    return { frozen: day, source };
  }

  /**
   * [№20] Faollik kalendari (heatmap) — oxirgi N kun: har kun uchun faoliyat soni,
   * muzlatilgan kunlar ochiq `frozen: true` bilan (soxta "bajarilgan" emas).
   */
  async calendar(userId: string, days = 84) {
    const [acts, freezes] = await Promise.all([
      this.activityDays(userId, days),
      this.repo.listFreezeDaysFrom(userId, utcDay(new Date(Date.now() - days * DAY_MS))),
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
