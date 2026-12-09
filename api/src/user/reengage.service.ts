import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { PRACTICE_KINDS } from "../common/kinds";

/**
 * [№14] Bot re-engagement — REAL DB triggerlaridan kelib chiqadigan xabarlar.
 * Qat'iy qoidalar:
 *  - foydalanuvchiga kuniga MAX 1 xabar (lastReengageAt);
 *  - opt-out (notifyOptOut) mutlaqo hurmat qilinadi;
 *  - soxta sabab YO'Q — har xabar aniq DB holatidan (streak xavfi / live / navbat);
 *  - deep-link `startapp` bilan to'g'ridan-to'g'ri kerakli joyga olib boradi.
 * Ishga tushirish: ichki cron (har soat) — bot alohida jarayon bo'lsa ham
 * xabarlar Bot API orqali to'g'ridan-to'g'ri yuboriladi.
 */

const DAY_MS = 24 * 3600_000;
const utcDay = (d: Date) => d.toISOString().slice(0, 10);

type Reason = "streak_risk" | "live_soon" | "review_due";

interface Candidate {
  userId: string;
  telegramId: string;
  lang: string;
  reason: Reason;
  params: Record<string, string>;
}

const TEXTS: Record<string, Record<Reason, (p: Record<string, string>) => string>> = {
  uz: {
    streak_risk: (p) =>
      `🔥 ${p.streak} kunlik seriyangiz bugun uzilishi mumkin. 1 ta test — va seriya saqlanadi!`,
    live_soon: (p) => `⚡️ "${p.name}" jonli testi 30 daqiqada boshlanadi. Qatnashasizmi?`,
    review_due: (p) => `📚 ${p.n} ta savol takrorlashga tayyor. 5 daqiqa — xotira mustahkamlanadi.`,
  },
  ru: {
    streak_risk: (p) =>
      `🔥 Ваша серия из ${p.streak} дней может прерваться сегодня. 1 тест — и серия сохранится!`,
    live_soon: (p) => `⚡️ Живой тест "${p.name}" начнётся через 30 минут. Участвуете?`,
    review_due: (p) => `📚 ${p.n} вопросов готовы к повторению. 5 минут — и память закрепится.`,
  },
  en: {
    streak_risk: (p) => `🔥 Your ${p.streak}-day streak may break today. One test keeps it alive!`,
    live_soon: (p) => `⚡️ Live test "${p.name}" starts in 30 minutes. Joining?`,
    review_due: (p) => `📚 ${p.n} questions are due for review. Five minutes locks them in.`,
  },
  kk: {
    streak_risk: (p) =>
      `🔥 ${p.streak} күндік топтамаңыз бүгін үзілуі мүмкін. 1 тест — топтама сақталады!`,
    live_soon: (p) => `⚡️ "${p.name}" тікелей тесті 30 минуттан кейін басталады. Қатысасыз ба?`,
    review_due: (p) => `📚 ${p.n} сұрақ қайталауға дайын. 5 минут — есте жақсы қалады.`,
  },
};

@Injectable()
export class ReengageService {
  private readonly logger = new Logger(ReengageService.name);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** API ishga tushganda soatlik tsikl (cron paket kerak emas). */
  start(): void {
    if (this.timer || process.env.REENGAGE_ENABLED !== "1") return;
    this.timer = setInterval(() => void this.runOnce().catch(() => undefined), 60 * 60_000);
    this.logger.log("reengage cron yoqildi (soatlik)");
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Bitta tsikl: nomzodlarni topib, har biriga MAX 1 xabar yuboradi. */
  async runOnce(): Promise<{ sent: number; skipped: number }> {
    const cands = await this.candidates();
    let sent = 0;
    let skipped = 0;
    for (const c of cands) {
      const okSent = await this.send(c);
      if (okSent) {
        sent++;
        await this.prisma.user.update({
          where: { id: c.userId },
          data: { lastReengageAt: new Date() },
        });
      } else skipped++;
    }
    return { sent, skipped };
  }

  /** REAL triggerlar — prioritet: live (vaqtga bog'liq) → streak xavfi → takrorlash navbati. */
  async candidates(): Promise<Candidate[]> {
    const now = new Date();
    const since = new Date(now.getTime() - DAY_MS);
    const users = await this.prisma.user.findMany({
      where: {
        isBlocked: false,
        notifyOptOut: false,
        OR: [{ lastReengageAt: null }, { lastReengageAt: { lt: since } }], // kuniga max 1
      },
      select: { id: true, telegramId: true, language: true },
    });
    if (!users.length) return [];

    // 30 daqiqa ichida boshlanadigan live test (real jadval)
    const soon = await this.prisma.liveTest.findFirst({
      where: {
        isDeleted: false,
        isActive: true,
        scheduledTime: { gte: now, lte: new Date(now.getTime() + 30 * 60_000) },
      },
      include: { translations: true },
    });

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
      const todayCount = await this.prisma.attempt.count({
        where: {
          userId: u.id,
          status: "completed",
          kind: { notIn: [...PRACTICE_KINDS] },
          finishedAt: { gte: new Date(`${utcDay(now)}T00:00:00.000Z`) },
        },
      });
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
      const due = await this.prisma.reviewItem.count({
        where: { userId: u.id, suspended: false, dueAt: { lte: now } },
      });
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
    const rows = await this.prisma.attempt.findMany({
      where: { userId, status: "completed", finishedAt: { not: null } },
      select: { finishedAt: true },
      orderBy: { finishedAt: "desc" },
      take: 200,
    });
    const days = new Set(rows.map((r) => utcDay(r.finishedAt as Date)));
    const freezes = await this.prisma.streakFreezeUse.findMany({
      where: { userId },
      select: { day: true },
    });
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

  /**
   * Deep-link Mini App'ning kerakli bo'limiga.
   * `?startapp=` FAQAT BotFather'да "Main Mini App" yoqilganda ishlaydi
   * (getMe → has_main_web_app); aks holda klient "Bot Application not found"
   * deydi. Shu bois default — har doim ishlaydigan `?start=` payload
   * (bot javobidagi web_app tugmasi `?p=<target>` bilan ochadi).
   * Main Mini App yoqilgach `MINIAPP_MAIN=1` qo'yilsa — bir tap'lik havola.
   */
  private deepLink(reason: Reason): string {
    const bot = process.env.BOT_USERNAME || "OliyMatematikaTVbot";
    const target = reason === "live_soon" ? "live" : reason === "review_due" ? "review" : "tests";
    return process.env.MINIAPP_MAIN === "1"
      ? `https://t.me/${bot}?startapp=${target}`
      : `https://t.me/${bot}?start=${target}`;
  }

  private async send(c: Candidate): Promise<boolean> {
    const token = process.env.BOT_TOKEN;
    if (!token) return false;
    const texts = TEXTS[c.lang] ?? TEXTS.uz;
    const body = texts[c.reason](c.params);
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: Number(c.telegramId),
          text: body,
          reply_markup: {
            inline_keyboard: [[{ text: "▶️ Ochish", url: this.deepLink(c.reason) }]],
          },
        }),
      });
      const json = (await res.json()) as { ok: boolean; error_code?: number };
      // Bloklangan/o'chirilgan chat — boshqa bezovta qilmaymiz
      if (!json.ok && (json.error_code === 403 || json.error_code === 400)) {
        await this.prisma.user.update({ where: { id: c.userId }, data: { notifyOptOut: true } });
      }
      return json.ok;
    } catch (e) {
      this.logger.warn(`reengage yuborilmadi: ${(e as Error).message}`);
      return false;
    }
  }

  /** Foydalanuvchi sozlamasi — Profil ekranidan boshqariladi. */
  async setOptOut(userId: string, optOut: boolean) {
    const u = await this.prisma.user.update({
      where: { id: userId },
      data: { notifyOptOut: optOut },
      select: { notifyOptOut: true },
    });
    return { notifyOptOut: u.notifyOptOut };
  }

  async getOptOut(userId: string) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { notifyOptOut: true },
    });
    return { notifyOptOut: u?.notifyOptOut ?? false };
  }
}
