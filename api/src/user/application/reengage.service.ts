import { Inject, Injectable, Logger } from "@nestjs/common";
import { REENGAGE_TEXTS, type ReengageReason } from "../domain/reengage-texts";
import {
  REENGAGE_SENDER,
  USER_REPOSITORY,
  type ReengageSender,
  type UserRepository,
} from "./user.repository";

/**
 * [№14] Bot re-engagement — REAL DB triggerlaridan kelib chiqadigan xabarlar.
 * Qat'iy qoidalar:
 *  - foydalanuvchiga kuniga MAX 1 xabar (lastReengageAt);
 *  - opt-out (notifyOptOut) mutlaqo hurmat qilinadi;
 *  - soxta sabab YO'Q — har xabar aniq DB holatidan (streak xavfi / live / navbat);
 *  - deep-link `startapp` bilan to'g'ridan-to'g'ri kerakli joyga olib boradi.
 * Ishga tushirish: presentation/reengage-loop.ts (soatlik) — xabarlar Bot API orqali yuboriladi.
 */

const DAY_MS = 24 * 3600_000;
const utcDay = (d: Date) => d.toISOString().slice(0, 10);

interface Candidate {
  userId: string;
  telegramId: string;
  lang: string;
  reason: ReengageReason;
  params: Record<string, string>;
}

@Injectable()
export class ReengageService {
  private readonly logger = new Logger(ReengageService.name);

  constructor(
    @Inject(USER_REPOSITORY) private readonly repo: UserRepository,
    @Inject(REENGAGE_SENDER) private readonly sender: ReengageSender,
  ) {}

  /** Bitta tsikl: nomzodlarni topib, har biriga MAX 1 xabar yuboradi. */
  async runOnce(): Promise<{ sent: number; skipped: number }> {
    const cands = await this.candidates();
    let sent = 0;
    let skipped = 0;
    for (const c of cands) {
      const okSent = await this.send(c);
      if (okSent) {
        sent++;
        await this.repo.setLastReengageAt(c.userId, new Date());
      } else skipped++;
    }
    return { sent, skipped };
  }

  /** REAL triggerlar — prioritet: live (vaqtga bog'liq) → streak xavfi → takrorlash navbati. */
  async candidates(): Promise<Candidate[]> {
    const now = new Date();
    const since = new Date(now.getTime() - DAY_MS);
    const users = await this.repo.findReengageCandidates(since); // kuniga max 1
    if (!users.length) return [];

    // 30 daqiqa ichida boshlanadigan live test (real jadval)
    const soon = await this.repo.findSoonLiveTest(now, new Date(now.getTime() + 30 * 60_000));

    const out: Candidate[] = [];
    for (const u of users) {
      const lang = u.language || "uz";
      if (soon) {
        const name =
          soon.translations.find((t) => t.lang === lang)?.name ??
          soon.translations[0]?.name ??
          "Live";
        out.push({
          userId: u.id,
          telegramId: u.telegramId,
          lang,
          reason: "live_soon",
          params: { name },
        });
        continue;
      }
      // Streak xavfi: seriya bor, bugun faoliyat yo'q, soat >= 18 UTC+5 ≈ 13 UTC
      const streak = await this.streakOf(u.id);
      const todayCount = await this.repo.countRealTestsSince(
        u.id,
        new Date(`${utcDay(now)}T00:00:00.000Z`),
      );
      if (streak > 0 && todayCount === 0 && now.getUTCHours() >= 13) {
        out.push({
          userId: u.id,
          telegramId: u.telegramId,
          lang,
          reason: "streak_risk",
          params: { streak: String(streak) },
        });
        continue;
      }
      // Takrorlash navbati (kamida 5 savol)
      const due = await this.repo.countDueReviewItems(u.id, now);
      if (due >= 5) {
        out.push({
          userId: u.id,
          telegramId: u.telegramId,
          lang,
          reason: "review_due",
          params: { n: String(due) },
        });
      }
    }
    return out;
  }

  private async streakOf(userId: string): Promise<number> {
    const rows = await this.repo.listRecentAttemptFinishes(userId, 200);
    const days = new Set(rows.map((r) => utcDay(r.finishedAt!)));
    const freezes = await this.repo.listFreezeDays(userId);
    for (const f of freezes) days.add(f.day);
    const cur = new Date();
    cur.setUTCHours(0, 0, 0, 0);
    if (!days.has(utcDay(cur))) cur.setUTCDate(cur.getUTCDate() - 1);
    let n = 0;
    while (days.has(utcDay(cur))) {
      n++;
      cur.setUTCDate(cur.getUTCDate() - 1);
    }
    return n;
  }

  private async send(c: Candidate): Promise<boolean> {
    const texts = REENGAGE_TEXTS[c.lang] ?? REENGAGE_TEXTS.uz;
    const text = texts[c.reason](c.params);
    const res = await this.sender.send({ telegramId: c.telegramId, reason: c.reason, text });
    // Bloklangan/o'chirilgan chat — boshqa bezovta qilmaymiz
    if (!res.ok && (res.errorCode === 403 || res.errorCode === 400)) {
      // A database error here must not stop the loop: the next candidates still get their message.
      try {
        await this.repo.setUserOptOut(c.userId);
      } catch (e) {
        this.logger.warn(`reengage yuborilmadi: ${(e as Error).message}`);
        return false;
      }
    }
    return res.ok;
  }

  /** Foydalanuvchi sozlamasi — Profil ekranidan boshqariladi. */
  async setOptOut(userId: string, optOut: boolean) {
    const u = await this.repo.updateUserOptOut(userId, optOut);
    return { notifyOptOut: u.notifyOptOut };
  }

  async getOptOut(userId: string) {
    const u = await this.repo.findUserOptOut(userId);
    return { notifyOptOut: u?.notifyOptOut ?? false };
  }
}
