import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { profileStats, rankUsers, referralReward } from "../domain/ranking";
import {
  USER_AVATAR_CACHE,
  USER_AVATAR_SOURCE,
  USER_REPOSITORY,
  type UserAvatar,
  type UserAvatarCache,
  type UserAvatarSource,
  type UserRepository,
} from "./user.repository";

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
const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class UserService {
  constructor(
    @Inject(USER_REPOSITORY) private readonly repo: UserRepository,
    @Inject(USER_AVATAR_CACHE) private readonly avatarCache: UserAvatarCache,
    @Inject(USER_AVATAR_SOURCE) private readonly avatarSource: UserAvatarSource,
  ) {}

  /**
   * Foydalanuvchi profil surati — Telegram Bot API orqali server-side proxy.
   * Frontend to'g'ridan-to'g'ri Telegram fayl-URL'ini ololmaydi (u tarkibida
   * BOT_TOKEN ochiq bo'ladi) — shu sabab rasm baytlari shu yerda yuklanib,
   * Redis'da keshlanadi va clientga toza binary sifatida uzatiladi.
   * null — surat yo'q yoki maxfiylik cheklagan (frontend halol initials fallback).
   */
  async avatar(userId: string): Promise<UserAvatar | null> {
    const cacheKey = `avatar:v2:${userId}`; // v2: mime normallashtirish (octet-stream→jpeg)dan keyin
    const hit = await this.avatarCache.get(cacheKey);
    if (hit !== null) {
      if (hit === "0") return null;
      const sep = hit.indexOf("|");
      if (sep > 0)
        return { mime: hit.slice(0, sep), data: Buffer.from(hit.slice(sep + 1), "base64") };
    }
    const user = await this.repo.findUserTelegramId(userId);
    if (!user) throw new NotFoundException("Foydalanuvchi topilmadi");
    const img = await this.avatarSource.fetch(user.telegramId);
    if (!img) {
      await this.avatarCache.set(cacheKey, "0", AVATAR_NEG_TTL);
      return null;
    }
    await this.avatarCache.set(cacheKey, `${img.mime}|${img.data.toString("base64")}`, AVATAR_TTL);
    return img;
  }

  /** Referral kodini userId'dan yasaydi (deep-link start-param). */
  private refCode(userId: string): string {
    return `${REF_PREFIX}${userId}`;
  }

  /** start-param'dan referrer userId'ni ajratadi (yaroqsiz bo'lsa null). */
  private parseRef(startParam: string): string | null {
    if (!startParam?.startsWith(REF_PREFIX)) return null;
    const id = startParam.slice(REF_PREFIX.length).trim();
    return id.length > 0 ? id : null;
  }

  /** Foydalanuvchining referral ma'lumoti — link + soni + mukofot. */
  async referral(userId: string) {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundException("Foydalanuvchi topilmadi");
    const count = await this.repo.countReferrals(userId);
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
    const referrer = await this.repo.findUserById(referrerId);
    if (!referrer) throw new NotFoundException("Taklif qiluvchi topilmadi");

    // [fraud] Faqat YANGI user (24 soat ichida ro'yxatdan o'tgan) referal bo'la oladi —
    // aks holda eski userlarni ref-havola bilan "ferma" qilib bo'lardi (pul mukofoti bilan KRITIK).
    const referred = await this.repo.findUserCreatedAt(referredId);
    if (referred && Date.now() - referred.createdAt.getTime() > DAY_MS) {
      return { claimed: false, reason: "not_new" };
    }

    // Bitta tranzaksiya (adapter): referral qatori va ikkala mukofot birga yoziladi yoki hech biri (R14).
    // Ikkitomonlama mukofot (№6): referrer to'liq mukofot, taklif qilingan esa xush-kelibsiz kun(lar).
    const claimed = await this.repo.claimReferral({
      referrerId,
      referredId,
      reward: REWARD_PER_REFERRAL,
      referrerDays: REWARD_PER_REFERRAL,
      referredDays: REFERRED_WELCOME_DAYS,
    });
    if (!claimed) return { claimed: false, reason: "already_referred" };

    return {
      claimed: true,
      referrerId,
      rewardDays: REWARD_PER_REFERRAL,
      welcomeDays: REFERRED_WELCOME_DAYS,
    };
  }

  /**
   * Leaderboard — urinishlar bo'yicha umumiy ball. `period`: week | all.
   * Reyting sof funksiya `rankUsers` bilan saralanadi.
   */
  async leaderboard(period: "week" | "all", limit = 50) {
    const since = period === "week" ? new Date(Date.now() - 7 * DAY_MS) : null;
    const scores = await this.repo.listRankScores(since);
    const totals = new Map<string, number>();
    for (const a of scores) {
      totals.set(a.userId, (totals.get(a.userId) ?? 0) + a.score);
    }
    const userIds = [...totals.keys()];
    const users = await this.repo.findUserNames(userIds);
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
   * ro'yxat bo'yicha hisoblanadi (leaderboard() top-limit'ga kesadi, shu bois
   * 50+ o'rindagi foydalanuvchi "rank" ko'rmay qolardi).
   */
  async myRank(userId: string, period: "week" | "all"): Promise<number | null> {
    const since = period === "week" ? new Date(Date.now() - 7 * DAY_MS) : null;
    const scores = await this.repo.listRankScores(since);
    const totals = new Map<string, number>();
    for (const a of scores) {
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
      // [psycho] Arxetip profil (mode=psycho) faoliyat/streakka KIRMAYDI — faqat klassik
      // simulyator (mode=sim) kuni sanaladi (adapter).
      this.repo.listRecentAttemptFinishes(userId, 400),
      this.repo.listRecentClassicSimFinishes(userId, 400),
      this.repo.listRecentLessonFinishes(userId, 400),
      // [P7] Faqat REAL 1v1 duel (user2Id != null) kuni streak faoliyatiga kiradi (adapter).
      this.repo.listRecentDuelFinishes(userId, 400),
    ]);
    const days = new Set<string>();
    for (const row of [...a, ...s, ...l, ...d]) {
      if (row.finishedAt) days.add(row.finishedAt.toISOString().slice(0, 10));
    }
    // [№20] Muzlatilgan kunlar seriyani UZMAYDI (kalendarda ochiq "freeze" deb ko'rsatiladi)
    const freezes = await this.repo.listFreezeDays(userId);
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
    // [TF-4] mashq kunlik vazifani yopmaydi (adapter).
    const completedToday = await this.repo.countRealTestsSince(userId, startOfDay);
    return { completedToday, target, done: completedToday >= target };
  }

  /** Ro'yxatdan o'tgan HAQIQIY foydalanuvchilar soni (onboarding ijtimoiy dalil uchun). */
  async userCount(): Promise<number> {
    return this.repo.countUsers();
  }

  /**
   * №16: Zaif mavzular — foydalanuvchining REAL javob tarixidan (AnswerLog →
   * Attempt → Test.moduleId → Module) modul kesimida aniqlik agregatsiyasi.
   * moduleId=null testlar tahlildan chiqariladi; modul bo'yicha kamida
   * WEAK_TOPIC_MIN_ANSWERS javob to'lmaguncha ready=false (halol holat).
   */
  async weakTopics(userId: string, lang: string) {
    const logs = await this.repo.listRealAnswerLogs(userId);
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
    const modules = await this.repo.findModulesWithTranslations(eligible.map(([id]) => id));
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
    const testsCompleted = await this.repo.countRealTests(userId);
    if (testsCompleted < MIN_TESTS) {
      return { ready: false, minTests: MIN_TESTS, testsCompleted };
    }
    const logs = await this.repo.listRealAnswerLogs(userId);
    const total = logs.length;
    const correct = logs.filter((l) => l.isCorrect).length;
    const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
    const coveredIds = new Set(
      logs.map((l) => l.attempt.test?.moduleId).filter((x): x is string => Boolean(x)),
    );
    const modulesTotal = await this.repo.countModulesWithTests();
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
    const u = await this.repo.findUserExamDate(userId);
    return { date: u?.examDate ? u.examDate.toISOString() : null };
  }

  /** Attestatsiya sanasini saqlaydi/tozalaydi. Faqat foydalanuvchining o'z tanlovi. */
  async setExamDate(userId: string, date: string | null): Promise<{ date: string | null }> {
    let parsed: Date | null = null;
    if (date !== null) {
      parsed = new Date(date);
      if (Number.isNaN(parsed.getTime())) throw new BadRequestException("Sana formati noto'g'ri");
    }
    const u = await this.repo.updateUserExamDate(userId, parsed);
    return { date: u.examDate ? u.examDate.toISOString() : null };
  }

  /** Profil statistikasi — yakunlangan test soni, o'rtacha, eng yaxshi foiz + real streak. */
  async stats(userId: string) {
    // [TF-4] mashq statistikani shishirmaydi (adapter).
    const attempts = await this.repo.listRealAttemptStats(userId);
    const s = profileStats(attempts);
    const [simCount, lessonCount, certCount, streak] = await Promise.all([
      // [psycho] Faqat klassik simulyator profil statistikasiga kiradi (adapter).
      this.repo.countClassicSims(userId),
      this.repo.countLessons(userId),
      this.repo.countCertificates(userId),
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
    const rows = await this.repo.listActiveAnnouncements(new Date());
    return rows.map((a) => {
      const tr2 =
        a.translations.find((x) => x.lang === lang) ??
        a.translations.find((x) => x.lang === "uz") ??
        a.translations[0];
      return { id: a.id, title: tr2?.title ?? "", body: tr2?.body ?? null };
    });
  }
}
