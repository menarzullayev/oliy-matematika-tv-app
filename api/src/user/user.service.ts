import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { PRACTICE_KINDS } from "../common/kinds";
import { RedisService } from "../redis/redis.service";
import { extendByDays } from "../shared/domain/subscription";
import { profileStats, rankUsers, referralReward } from "./ranking";

/** Referral deep-link start-param prefiksi (bot `/start ref_<userId>`). */
const REF_PREFIX = "ref_";
const REWARD_PER_REFERRAL = Number(process.env.REFERRAL_REWARD_DAYS ?? 3);
// Taklif qilingan foydalanuvchining xush-kelibsiz mukofoti (№6 — ikkitomonlama halqa).
const REFERRED_WELCOME_DAYS = Number(process.env.REFERRAL_WELCOME_DAYS ?? 1);

// №16: modul bo'yicha kamida shuncha javob to'planmaguncha tahlil ko'rsatilmaydi
// (2-3 javobdan "zaif mavzu" deyish statistik jihatdan insofsiz bo'lardi).
const WEAK_TOPIC_MIN_ANSWERS = 5;

const AVATAR_TTL = 21600; // 6 soat — profil surati kam o'zgaradi
const AVATAR_NEG_TTL = 3600; // "surat yo'q" ham keshlanadi (Telegram API'ni urmaslik uchun)
const AVATAR_MAX_BYTES = 1_000_000; // eng kichik PhotoSize ~5-30KB; himoya chegarasi

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /**
   * Foydalanuvchi profil surati — Telegram Bot API orqali server-side proxy.
   * Frontend to'g'ridan-to'g'ri Telegram fayl-URL'ini ololmaydi (u tarkibida
   * BOT_TOKEN ochiq bo'ladi) — shu sabab rasm baytlari shu yerda yuklanib,
   * Redis'да keshlanadi va clientga toza binary sifatida uzatiladi.
   * null — surat yo'q yoki maxfiylik cheklagan (frontend halol initials fallback).
   */
  async avatar(userId: string): Promise<{ mime: string; data: Buffer } | null> {
    const cacheKey = `avatar:v2:${userId}`; // v2: mime normallashtirish (octet-stream→jpeg)dan keyin
    const hit = await this.redis.get(cacheKey);
    if (hit !== null) {
      if (hit === "0") return null;
      const sep = hit.indexOf("|");
      if (sep > 0)
        return { mime: hit.slice(0, sep), data: Buffer.from(hit.slice(sep + 1), "base64") };
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { telegramId: true },
    });
    if (!user) throw new NotFoundException("Foydalanuvchi topilmadi");
    const img = await this.fetchTelegramAvatar(user.telegramId);
    if (!img) {
      await this.redis.set(cacheKey, "0", AVATAR_NEG_TTL);
      return null;
    }
    await this.redis.set(cacheKey, `${img.mime}|${img.data.toString("base64")}`, AVATAR_TTL);
    return img;
  }

  /** getUserProfilePhotos → getFile → yuklab olish. Har qanday xatoda null (halol fallback). */
  private async fetchTelegramAvatar(
    telegramId: string,
  ): Promise<{ mime: string; data: Buffer } | null> {
    const token = process.env.BOT_TOKEN;
    if (!token) return null;
    const api = `https://api.telegram.org/bot${token}`;
    try {
      const photosRes = await fetch(`${api}/getUserProfilePhotos?user_id=${telegramId}&limit=1`, {
        signal: AbortSignal.timeout(8000),
      });
      const photos = (await photosRes.json()) as {
        ok: boolean;
        result?: { photos?: { file_id: string }[][] };
      };
      // PhotoSize massivi kichikdan kattaga tartiblangan; [0] (~160px) 24-58px doiralar uchun yetarli.
      const fileId = photos.ok ? photos.result?.photos?.[0]?.[0]?.file_id : undefined;
      if (!fileId) return null;
      const fileRes = await fetch(`${api}/getFile?file_id=${encodeURIComponent(fileId)}`, {
        signal: AbortSignal.timeout(8000),
      });
      const file = (await fileRes.json()) as { ok: boolean; result?: { file_path?: string } };
      const path = file.ok ? file.result?.file_path : undefined;
      if (!path) return null;
      // DIQQAT: bu URL tarkibida BOT_TOKEN bor — faqat server ichida, clientga chiqmaydi.
      const imgRes = await fetch(`https://api.telegram.org/file/bot${token}/${path}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!imgRes.ok) return null;
      const data = Buffer.from(await imgRes.arrayBuffer());
      if (data.length === 0 || data.length > AVATAR_MAX_BYTES) return null;
      // Telegram fayl-serveri odatda application/octet-stream qaytaradi; profil
      // suratlari doim JPEG — aniq rasm-mime bo'lmasa normallashtiramiz.
      const rawMime = imgRes.headers.get("content-type") ?? "";
      const mime = rawMime.startsWith("image/") ? rawMime : "image/jpeg";
      return { mime, data };
    } catch {
      return null; // tarmoq/timeout — surat yo'q kabi (keyingi TTL'да qayta uriniladi)
    }
  }

  /** Referral kodini userId'дан yasaydi (deep-link start-param). */
  private refCode(userId: string): string {
    return `${REF_PREFIX}${userId}`;
  }

  /** start-param'дан referrer userId'ni ajratadi (yaroqsiz bo'lsa null). */
  private parseRef(startParam: string): string | null {
    if (!startParam?.startsWith(REF_PREFIX)) return null;
    const id = startParam.slice(REF_PREFIX.length).trim();
    return id.length > 0 ? id : null;
  }

  /** Foydalanuvchining referral ma'lumoti — link + soni + mukofot. */
  async referral(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("Foydalanuvchi topilmadi");
    const count = await this.prisma.referral.count({
      where: { referrerId: userId },
    });
    const botUser = process.env.BOT_USERNAME || "OliyMatematikaTVbot";
    const code = this.refCode(userId);
    return {
      code,
      link: `https://t.me/${botUser}?start=${code}`,
      count,
      rewardDays: referralReward(count, REWARD_PER_REFERRAL),
    };
  }

  /**
   * Referralni qayd etadi (bot `/start ref_<id>` yoki webapp). `startParam` —
   * referrer kodi. Faqat bir marta; o'ziga o'zi taqiqlanadi; referrer premium-kun oladi.
   */
  async claim(referredId: string, startParam: string) {
    const referrerId = this.parseRef(startParam);
    if (!referrerId) throw new BadRequestException("Referral kodi yaroqsiz");
    if (referrerId === referredId) {
      throw new BadRequestException("O'zini taklif qilib bo'lmaydi");
    }
    const referrer = await this.prisma.user.findUnique({
      where: { id: referrerId },
    });
    if (!referrer) throw new NotFoundException("Taklif qiluvchi topilmadi");

    // [fraud] Faqat YANGI user (24 soat ichida ro'yxatdan o'tgan) referal bo'la oladi —
    // aks holda eski userlarni ref-havola bilan "ferma" qilib bo'lardi (pul mukofoti bilan KRITIK).
    const referred = await this.prisma.user.findUnique({
      where: { id: referredId },
      select: { createdAt: true },
    });
    if (referred && Date.now() - referred.createdAt.getTime() > 24 * 60 * 60 * 1000) {
      return { claimed: false, reason: "not_new" };
    }

    // Har user faqat bir marta taklif qilinadi (referredId unique).
    const existing = await this.prisma.referral.findUnique({
      where: { referredId },
    });
    if (existing) {
      return { claimed: false, reason: "already_referred" };
    }

    await this.prisma.referral.create({
      data: { referrerId, referredId, reward: REWARD_PER_REFERRAL },
    });

    // Ikkitomonlama mukofot (№6): referrer to'liq mukofot, taklif qilingan
    // esa xush-kelibsiz premium-kun(lar) oladi — TON mini-app standartidagi
    // ikkitomonlama halqa (bir tomonlama halqa viral bo'lmaydi).
    await this.grantPremiumDays(referrerId, REWARD_PER_REFERRAL);
    await this.grantPremiumDays(referredId, REFERRED_WELCOME_DAYS);

    return {
      claimed: true,
      referrerId,
      rewardDays: REWARD_PER_REFERRAL,
      welcomeDays: REFERRED_WELCOME_DAYS,
    };
  }

  /** Foydalanuvchiga N premium-kun beradi (faol obunani uzaytiradi yoki yangi ochadi). */
  private async grantPremiumDays(userId: string, days: number): Promise<void> {
    if (days <= 0) return;
    const now = Date.now();
    const active = await this.prisma.subscription.findFirst({
      where: { userId, status: "active", expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: "desc" },
    });
    const currentExpiry = active?.expiresAt ? active.expiresAt.getTime() : null;
    const expiresAt = new Date(extendByDays(currentExpiry, days, now));
    if (active) {
      await this.prisma.subscription.update({ where: { id: active.id }, data: { expiresAt } });
    } else {
      await this.prisma.subscription.create({
        data: { userId, tier: "standart", startedAt: new Date(now), expiresAt, status: "active" },
      });
    }
    await this.prisma.user.update({ where: { id: userId }, data: { isPremium: true } });
  }

  /**
   * Leaderboard — urinishlar bo'yicha umumiy ball. `period`: week | all.
   * Reyting sof funksiya `rankUsers` bilan saralanadi.
   */
  async leaderboard(period: "week" | "all", limit = 50) {
    const since = period === "week" ? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) : null;
    const attempts = await this.prisma.attempt.findMany({
      where: {
        status: "completed",
        kind: { notIn: [...PRACTICE_KINDS] }, // [TF-4] mashq reytingga kirmaydi
        ...(since ? { finishedAt: { gte: since } } : {}),
      },
      select: { userId: true, score: true },
    });
    const totals = new Map<string, number>();
    for (const a of attempts) {
      totals.set(a.userId, (totals.get(a.userId) ?? 0) + a.score);
    }
    const userIds = [...totals.keys()];
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, fullName: true },
    });
    const nameById = new Map(users.map((u) => [u.id, u.fullName]));
    const rows = userIds.map((id) => ({
      userId: id,
      fullName: nameById.get(id) ?? "User",
      totalScore: totals.get(id) ?? 0,
    }));
    const ranked = rankUsers(rows).slice(0, limit);
    return { period, leaderboard: ranked };
  }

  /**
   * Joriy foydalanuvchining aniq o'rni — top-N kesishidan qat'i nazar TO'LIQ
   * ro'yxat bo'yicha hisoblanadi (leaderboard() top-limit'га kesadi, shu bois
   * 50+ o'rindagi foydalanuvchi "rank" ko'rmay qolardi).
   */
  async myRank(userId: string, period: "week" | "all"): Promise<number | null> {
    const since = period === "week" ? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) : null;
    const attempts = await this.prisma.attempt.findMany({
      where: {
        status: "completed",
        kind: { notIn: [...PRACTICE_KINDS] }, // [TF-4] mashq reytingga kirmaydi
        ...(since ? { finishedAt: { gte: since } } : {}),
      },
      select: { userId: true, score: true },
    });
    const totals = new Map<string, number>();
    for (const a of attempts) {
      totals.set(a.userId, (totals.get(a.userId) ?? 0) + a.score);
    }
    if (!totals.has(userId)) return null;
    const rows = [...totals.entries()].map(([id, totalScore]) => ({ userId: id, totalScore }));
    const ranked = rankUsers(rows);
    return ranked.find((r) => r.userId === userId)?.rank ?? null;
  }

  /**
   * Real streak — ketma-ket faoliyat kunlari (test/simulyator/dars yakunlangan
   * har qanday kun), UTC kun bo'yicha. Bugun faoliyat bo'lmasa ham (hali
   * bajarilmagan bo'lsa) kechadan boshlab ketma-ketlik uzilmagan hisoblanadi —
   * standart "joriy streak" semantikasi. Fabrikatsiya YO'Q — DB dan derived.
   */
  private async streak(userId: string): Promise<number> {
    const [a, s, l, d] = await Promise.all([
      this.prisma.attempt.findMany({
        where: { userId, status: "completed", finishedAt: { not: null } },
        select: { finishedAt: true },
        orderBy: { finishedAt: "desc" },
        take: 400,
      }),
      this.prisma.simulatorAttempt.findMany({
        // [psycho] Arxetip profil (mode=psycho) faoliyat/streakka KIRMAYDI — u "amaliyot"
        // emas, ballsiz insayt; faqat klassik simulyator (mode=sim) kuni sanaladi.
        where: {
          userId,
          status: "completed",
          finishedAt: { not: null },
          simulator: { mode: "sim" },
        },
        select: { finishedAt: true },
        orderBy: { finishedAt: "desc" },
        take: 400,
      }),
      this.prisma.lessonAttempt.findMany({
        where: { userId, status: "completed", finishedAt: { not: null } },
        select: { finishedAt: true },
        orderBy: { finishedAt: "desc" },
        take: 400,
      }),
      // [P7] Faqat REAL 1v1 duel (user2Id != null) kuni streak faoliyatiga kiradi.
      // Bot-duel (user2Id null) ATAYLAB istisno — aks holda botga cheksiz o'ynab
      // streak farming qilinardi. Duel g'alaba emas, ISHTIROK kuni sanaladi.
      this.prisma.duel.findMany({
        where: {
          status: "finished",
          finishedAt: { not: null },
          user2Id: { not: null },
          OR: [{ user1Id: userId }, { user2Id: userId }],
        },
        select: { finishedAt: true },
        orderBy: { finishedAt: "desc" },
        take: 400,
      }),
    ]);
    const days = new Set<string>();
    for (const row of [...a, ...s, ...l, ...d]) {
      if (row.finishedAt) days.add(row.finishedAt.toISOString().slice(0, 10));
    }
    // [№20] Muzlatilgan kunlar seriyani UZMAYDI (kalendarda ochiq "freeze" deb ko'rsatiladi)
    const freezes = await this.prisma.streakFreezeUse.findMany({
      where: { userId },
      select: { day: true },
    });
    for (const f of freezes) days.add(f.day);
    const cursor = new Date();
    cursor.setUTCHours(0, 0, 0, 0);
    if (!days.has(cursor.toISOString().slice(0, 10))) {
      cursor.setUTCDate(cursor.getUTCDate() - 1); // bugun hali yo'q — kechadan boshlab sanaymiz
    }
    let streak = 0;
    while (days.has(cursor.toISOString().slice(0, 10))) {
      streak++;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    return streak;
  }

  /**
   * Kunlik vazifa — bugun (UTC kun boshidan) yakunlangan test soni real hisoblanadi.
   * Target qattiq belgilangan (1 test/kun) — soxta progress/mukofot YO'Q, faqat real son.
   */
  async dailyChallenge(
    userId: string,
  ): Promise<{ completedToday: number; target: number; done: boolean }> {
    const target = 1;
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const completedToday = await this.prisma.attempt.count({
      where: {
        userId,
        status: "completed",
        kind: { notIn: [...PRACTICE_KINDS] }, // [TF-4] mashq kunlik vazifani yopmaydi
        finishedAt: { gte: startOfDay },
      },
    });
    return { completedToday, target, done: completedToday >= target };
  }

  /** Ro'yxatdan o'tgan HAQIQIY foydalanuvchilar soni (onboarding ijtimoiy dalil uchun). */
  async userCount(): Promise<number> {
    return this.prisma.user.count();
  }

  /**
   * №16: Zaif mavzular — foydalanuvchining REAL javob tarixidan (AnswerLog →
   * Attempt → Test.moduleId → Module) modul kesimida aniqlik agregatsiyasi.
   * moduleId=null testlar tahlildan chiqariladi; modul bo'yicha kamida
   * WEAK_TOPIC_MIN_ANSWERS javob to'lmaguncha ready=false (halol holat).
   */
  async weakTopics(userId: string, lang: string) {
    const logs = await this.prisma.answerLog.findMany({
      where: { attempt: { userId, kind: { notIn: [...PRACTICE_KINDS] } } }, // [TF-4] readiness — imtihon signali
      select: {
        isCorrect: true,
        attempt: { select: { test: { select: { moduleId: true } } } },
      },
    });
    const agg = new Map<string, { total: number; correct: number }>();
    for (const l of logs) {
      const mid = l.attempt.test?.moduleId;
      if (!mid) continue;
      const a = agg.get(mid) ?? { total: 0, correct: 0 };
      a.total += 1;
      if (l.isCorrect) a.correct += 1;
      agg.set(mid, a);
    }
    const eligible = [...agg.entries()].filter(([, a]) => a.total >= WEAK_TOPIC_MIN_ANSWERS);
    if (eligible.length === 0) {
      return { ready: false, minAnswers: WEAK_TOPIC_MIN_ANSWERS, topics: [] };
    }
    const modules = await this.prisma.module.findMany({
      where: { id: { in: eligible.map(([id]) => id) } },
      include: { translations: true },
    });
    const nameById = new Map(
      modules.map((m) => [
        m.id,
        m.translations.find((x) => x.lang === lang)?.name ??
          m.translations.find((x) => x.lang === "uz")?.name ??
          m.translations[0]?.name ??
          "",
      ]),
    );
    const topics = eligible
      .map(([moduleId, a]) => ({
        moduleId,
        name: nameById.get(moduleId) ?? "",
        accuracy: Math.round((a.correct / a.total) * 100),
        answered: a.total,
      }))
      .sort((x, y) => x.accuracy - y.accuracy)
      .slice(0, 3);
    return { ready: true, minAnswers: WEAK_TOPIC_MIN_ANSWERS, topics };
  }

  /**
   * №19: Tayyorgarlik ko'rsatkichi — PROGNOZ EMAS, faoliyat-agregat.
   * Ochiq formula (UI'da ham ko'rsatiladi): score = 0.6·aniqlik + 0.4·modul-qamrov.
   * Kamida READINESS_MIN_TESTS yakunlangan test bo'lmaguncha ready=false.
   */
  async readiness(userId: string) {
    const MIN_TESTS = 3;
    const testsCompleted = await this.prisma.attempt.count({
      where: { userId, status: "completed", kind: { notIn: [...PRACTICE_KINDS] } }, // [TF-4]
    });
    if (testsCompleted < MIN_TESTS) {
      return { ready: false, minTests: MIN_TESTS, testsCompleted };
    }
    const logs = await this.prisma.answerLog.findMany({
      where: { attempt: { userId, kind: { notIn: [...PRACTICE_KINDS] } } }, // [TF-4] readiness — imtihon signali
      select: {
        isCorrect: true,
        attempt: { select: { test: { select: { moduleId: true } } } },
      },
    });
    const total = logs.length;
    const correct = logs.filter((l) => l.isCorrect).length;
    const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
    const coveredIds = new Set(
      logs.map((l) => l.attempt.test?.moduleId).filter((x): x is string => Boolean(x)),
    );
    const modulesTotal = await this.prisma.module.count({
      where: {
        isDeleted: false,
        isActive: true,
        tests: { some: { isDeleted: false, isActive: true } },
      },
    });
    const modulesCovered = [...coveredIds].length;
    const coveragePct =
      modulesTotal > 0
        ? Math.round((Math.min(modulesCovered, modulesTotal) / modulesTotal) * 100)
        : 0;
    const score = Math.round(0.6 * accuracy + 0.4 * coveragePct);
    return {
      ready: true,
      score,
      accuracy,
      coveragePct,
      modulesCovered,
      modulesTotal,
      minTests: MIN_TESTS,
      testsCompleted,
    };
  }

  /** Foydalanuvchi O'ZI kiritgan attestatsiya sanasi (countdown uchun) — null bo'lishi mumkin. */
  async examDate(userId: string): Promise<{ date: string | null }> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { examDate: true },
    });
    return { date: u?.examDate ? u.examDate.toISOString() : null };
  }

  /** Attestatsiya sanasini saqlaydi/tozalaydi. Faqat foydalanuvchining o'z tanlovi. */
  async setExamDate(userId: string, date: string | null): Promise<{ date: string | null }> {
    let parsed: Date | null = null;
    if (date !== null) {
      parsed = new Date(date);
      if (Number.isNaN(parsed.getTime())) throw new BadRequestException("Sana formati noto'g'ri");
    }
    const u = await this.prisma.user.update({
      where: { id: userId },
      data: { examDate: parsed },
      select: { examDate: true },
    });
    return { date: u.examDate ? u.examDate.toISOString() : null };
  }

  /** Profil statistikasi — yakunlangan test soni, o'rtacha, eng yaxshi foiz + real streak. */
  async stats(userId: string) {
    const attempts = await this.prisma.attempt.findMany({
      where: { userId, kind: { notIn: [...PRACTICE_KINDS] } }, // [TF-4] mashq statistikani shishirmaydi
      select: { percentage: true, status: true },
    });
    const s = profileStats(attempts);
    const [simCount, lessonCount, certCount, streak] = await Promise.all([
      this.prisma.simulatorAttempt.count({
        // [psycho] Faqat klassik simulyator profil statistikasiga kiradi (arxetip profil emas).
        where: { userId, status: "completed", simulator: { mode: "sim" } },
      }),
      this.prisma.lessonAttempt.count({
        where: { userId, status: "completed" },
      }),
      this.prisma.certificate.count({ where: { userId, isDeleted: false } }),
      this.streak(userId),
    ]);
    return {
      testsCompleted: s.completed,
      avgPercent: s.avgPercent,
      bestPercent: s.bestPercent,
      simulatorsCompleted: simCount,
      lessonsCompleted: lessonCount,
      certificates: certCount,
      streak,
    };
  }

  /** [№21] Faol e'lonlar (sana oynasi ichida) — Home banneri uchun, lokalizatsiyalangan. */
  async announcements(lang: string) {
    const now = new Date();
    const rows = await this.prisma.announcement.findMany({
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
    return rows.map((a) => {
      const tr2 =
        a.translations.find((x) => x.lang === lang) ??
        a.translations.find((x) => x.lang === "uz") ??
        a.translations[0];
      return { id: a.id, title: tr2?.title ?? "", body: tr2?.body ?? null };
    });
  }
}
