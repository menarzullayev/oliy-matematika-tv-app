import { Inject, Injectable } from "@nestjs/common";
import { logger } from "../../common/logger";
import { shouldActivateNow, shouldFinishNow } from "../domain/scheduler";
import { LIVE_REPOSITORY, type LiveRepository } from "./live.repository";

/**
 * Jonli sessiya scheduler [MP-056].
 *
 * Har daqiqa:
 *  1) `scheduledTime` yetgan faol testlar uchun (ochiq sessiyasi bo'lmasa)
 *     `active` sessiya YARATADI — idempotent (ochiq sessiya bor bo'lsa tegmaydi).
 *  2) vaqt chegarasidan oshgan `active` sessiyalarni `finished`ga o'tkazadi.
 *
 * Sof qaror predikatlari `domain/scheduler.ts`da (unit-test qilingan); bu servis
 * faqat repozitoriy orqali DB o'qish/yozishni bog'laydi. Cron trigger — presentation'da.
 */
@Injectable()
export class LiveSchedulerService {
  constructor(@Inject(LIVE_REPOSITORY) private readonly repo: LiveRepository) {}

  async tick(now: Date = new Date()): Promise<void> {
    try {
      const activated = await this.activateDue(now);
      const finished = await this.finishExpired(now);
      const sweptDuels = await this.sweepZombieDuels(now);
      if (activated > 0 || finished > 0 || sweptDuels > 0) {
        logger.info("live_scheduler_tick", { activated, finished, sweptDuels });
      }
    } catch (e) {
      // Scheduler hech qachon jarayonni yiqitmasin — best-effort.
      logger.error("live_scheduler_error", { error: (e as Error).message });
    }
  }

  /**
   * [P1] Tashlab ketilgan (zombi) duellarni tozalash — o'yinchi disconnect qilsa
   * yoki reload qilsa duel abadiy `active` qolardi. Grace muddatidan (30 daq)
   * oshgan active duellar `finished`ga o'tkaziladi (server ballari o'zgarmaydi).
   */
  private async sweepZombieDuels(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - 30 * 60_000);
    const count = await this.repo.sweepZombieDuels(cutoff, now);
    // Stale matchmaking navbatlarini ham tozalaymiz (heartbeat yo'q).
    await this.repo.deleteStaleQueueRows(new Date(now.getTime() - 60_000));
    return count;
  }

  /** `scheduledTime` yetgan testlar uchun (agar ochiq sessiya yo'q bo'lsa) active sessiya yaratadi. */
  private async activateDue(now: Date): Promise<number> {
    const tests = await this.repo.listScheduledLiveTests();
    let activated = 0;
    for (const test of tests) {
      if (!shouldActivateNow(test, now)) continue;
      // Idempotent: allaqachon ochiq (scheduled|active) sessiya bo'lsa yaratmaymiz.
      const open = await this.repo.findOpenSession(test.id);
      if (open) continue;
      await this.repo.createSession(test.id);
      activated++;
    }
    return activated;
  }

  /** Vaqt chegarasidan oshgan active sessiyalarni finished qiladi. */
  private async finishExpired(now: Date): Promise<number> {
    const sessions = await this.repo.listActiveSessionsWithLimit();
    let finished = 0;
    for (const s of sessions) {
      const limit = s.liveTest.timeLimitMinutes;
      // Vaqt chegarasi + 1 daqiqa bufer; chegara 0 bo'lsa avtomatik yakunlanmaydi.
      const durationMs = limit > 0 ? (limit + 1) * 60 * 1000 : 0;
      if (!shouldFinishNow(s.createdAt, now, durationMs)) continue;
      await this.repo.markSessionFinished(s.id, now);
      finished++;
    }
    return finished;
  }
}
