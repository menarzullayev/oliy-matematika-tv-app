import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { computeScore } from "./scoring";
import { isPracticeKind, PRACTICE_KINDS } from "../common/kinds";
import { logger } from "../common/logger";

/**
 * [psycho] Birinchi test yakunlangач botda ko'rsatiladigan taklif matni (til bo'yicha).
 * Halol ramka: "ballsiz, mulohaza uchun" — ilmiy tashxis emas.
 */
const PSYCHO_PROMPT_TEXT: Record<string, string> = {
  uz: "🎉 Birinchi testni yakunladingiz! Endi o'zingizni boshqacha sinab ko'ring — qanday ta'lim menejerisiz? Qisqa profil o'yini kuchli tomonlaringizni ochadi (ballsiz, mulohaza uchun).",
  ru: "🎉 Вы завершили первый тест! Теперь узнайте себя с другой стороны — какой вы менеджер образования? Короткая игра-профиль раскроет ваши сильные стороны (без баллов, для размышления).",
  en: "🎉 You finished your first test! Now discover another side of yourself — what kind of education manager are you? A short profile game reveals your strengths (no scores, for reflection).",
  kk: "🎉 Бірінші тестті аяқтадыңыз! Енді өзіңізді басқа қырынан танып көріңіз — қандай білім менеджерісіз? Қысқа профиль ойыны күшті жақтарыңызды ашады (баллсыз, ой елегінен өткізу үшін).",
};
const PSYCHO_PROMPT_BTN: Record<string, string> = {
  uz: "🧭 Profilni aniqlash",
  ru: "🧭 Узнать профиль",
  en: "🧭 Find my profile",
  kk: "🧭 Профильді анықтау",
};

/** [T11] Takrorlash zinapoyasi (kunlarda): stage → keyingi muddat. */
const REVIEW_LADDER_DAYS = [1, 3, 7, 16];
/** [T11] Chiqish mezoni: TURLI kunlarda shuncha marta to'g'ri. */
const REVIEW_GRADUATE_DAYS = 2;
/** [T14] Shuncha lapse'dan keyin savol leech — mexanik takror to'xtatiladi. */
const LEECH_LAPSES = 3;

/** [T13] CBT (imtihon-sim) kind'lari: javob to'g'riligi YAKUNGACHA oshkor qilinmaydi,
 * javobni o'zgartirish mumkin, palitra neytral. */
const CBT_KINDS = ["attestatsiya", "max20"];
const isCbtKind = (kind: string) => CBT_KINDS.includes(kind);

/** [T8] Deterministik PRNG (mulberry32) — per-attempt seed bilan shuffle. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seededShuffle<T>(arr: T[], rnd: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function metaSeed(meta: string | null): number | null {
  if (!meta) return null;
  try {
    const parsed = JSON.parse(meta) as { seed?: unknown };
    return typeof parsed.seed === "number" ? parsed.seed : null;
  } catch {
    return null;
  }
}

/** [T12] testId=null urinishlarda savol to'plami meta JSON'da saqlanadi. */
function metaQuestionIds(meta: string | null): string[] {
  if (!meta) return [];
  try {
    const parsed = JSON.parse(meta) as { questionIds?: unknown };
    return Array.isArray(parsed.questionIds)
      ? parsed.questionIds.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

function tr<T extends { lang: string }>(arr: T[], lang: string): T | undefined {
  return arr.find((x) => x.lang === lang) ?? arr.find((x) => x.lang === "uz") ?? arr[0];
}

// [T16] Sertifikatga yaroqlilik chegarasi — certificates.service bilan BIR manba (env).
const CERT_PASS_PERCENT = Number(process.env.CERT_PASS_PERCENT ?? 60);
// [T1] Deadline'dan keyingi tarmoq-kechikish uchun imtiyoz oynasi.
const DEADLINE_GRACE_MS = 30_000;

@Injectable()
export class TestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** Test to'plamlari ro'yxati (jamlangan ko'rinish). */
  async listCollections(lang: string) {
    const rows = await this.prisma.testCollection.findMany({
      where: { isDeleted: false, isActive: true },
      include: { translations: true, _count: { select: { items: true } } },
      orderBy: { order: "asc" },
    });
    return rows.map((c) => ({
      id: c.id,
      title: tr(c.translations, lang)?.title ?? "",
      description: tr(c.translations, lang)?.description ?? "",
      testCount: c._count.items,
    }));
  }

  /** Bitta to'plam detali — ichidagi (real, faol) testlar ro'yxati bilan. */
  async getCollection(id: string, lang: string) {
    const c = await this.prisma.testCollection.findFirst({
      where: { id, isDeleted: false },
      include: {
        translations: true,
        items: {
          orderBy: { order: "asc" },
          include: {
            test: {
              include: { translations: true, _count: { select: { questions: true } } },
            },
          },
        },
      },
    });
    if (!c) throw new NotFoundException("To'plam topilmadi");
    return {
      id: c.id,
      title: tr(c.translations, lang)?.title ?? "",
      description: tr(c.translations, lang)?.description ?? "",
      tests: c.items
        .filter((it) => !it.test.isDeleted && it.test.isActive)
        .map((it) => ({
          id: it.test.id,
          title: tr(it.test.translations, lang)?.title ?? "",
          timeLimit: it.test.timeLimit,
          tier: it.test.tier,
          isDemo: it.test.isDemo,
          kind: it.test.kind,
          questionCount: it.test._count.questions,
        })),
    };
  }

  async list(lang: string) {
    // Cache-aside [MP-012]: testlar ro'yxati kam o'zgaradi. Redis yo'q bo'lsa
    // `cached` to'g'ridan-to'g'ri loader'ni ishga tushiradi (DB fallback).
    return this.redis.cached(`tests:list:${lang}`, 60, async () => {
      const tests = await this.prisma.test.findMany({
        where: { isDeleted: false, isActive: true },
        include: { translations: true, _count: { select: { questions: true } } },
        orderBy: { createdAt: "desc" },
      });
      return tests.map((t) => ({
        id: t.id,
        title: tr(t.translations, lang)?.title ?? "",
        timeLimit: t.timeLimit,
        tier: t.tier,
        isDemo: t.isDemo,
        kind: t.kind,
        moduleId: t.moduleId, // [T30] zaif-mavzu → modul bo'yicha filtr
        questionCount: t._count.questions,
      }));
    });
  }

  /**
   * [T7] Test detali — kirish nazorati bilan: inactive test oddiy foydalanuvchiga
   * ko'rinmaydi, premium test esa attempt ochmasdan ham to'lovsiz o'qilmaydi
   * (startAttempt'dagi FIX-1 fail-closed naqshi shu yerga ham).
   */
  async getTest(userId: string, id: string, lang: string) {
    const test = await this.prisma.test.findFirst({
      where: { id, isDeleted: false },
      select: { tier: true, isDemo: true, isActive: true },
    });
    if (!test) throw new NotFoundException("Test topilmadi");
    const gated = test.tier !== "free" && !test.isDemo;
    if (!test.isActive || gated) {
      const u = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { isPremium: true, role: true },
      });
      const isAdmin = u?.role === "admin" || u?.role === "superadmin";
      if (!test.isActive && !isAdmin) throw new NotFoundException("Test topilmadi");
      if (gated && !isAdmin && u?.isPremium !== true) {
        throw new ForbiddenException("Bu test premium — tarifni yangilang");
      }
    }
    return this.loadTestDetail(id, lang);
  }

  /** Test + savollar — VARIANTLARDA is_correct YO'Q (server-only, adolat). Kirish nazorati YO'Q — chaqiruvchi tekshiradi. */
  private async loadTestDetail(id: string, lang: string) {
    const test = await this.prisma.test.findFirst({
      where: { id, isDeleted: false },
      include: {
        translations: true,
        questions: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: {
            translations: true,
            options: {
              where: { isDeleted: false },
              orderBy: { order: "asc" },
              include: { translations: true },
            },
          },
        },
      },
    });
    if (!test) throw new NotFoundException("Test topilmadi");
    return {
      id: test.id,
      title: tr(test.translations, lang)?.title ?? "",
      timeLimit: test.timeLimit,
      questions: test.questions.map((q) => ({
        id: q.id,
        content: tr(q.translations, lang)?.content ?? "",
        points: q.points,
        order: q.order,
        type: q.type,
        options: q.options.map((o) => ({
          id: o.id,
          text: tr(o.translations, lang)?.text ?? "",
          order: o.order,
        })),
      })),
    };
  }

  /** [O3] Paywall — fail-closed: pullik (demo bo'lmagan) testga faqat premium/admin. */
  private async assertCanAccess(userId: string, test: { tier: string; isDemo: boolean }) {
    if (test.tier === "free" || test.isDemo) return;
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isPremium: true, role: true },
    });
    const allowed = u?.role === "admin" || u?.role === "superadmin" || u?.isPremium === true;
    if (!allowed) throw new ForbiddenException("Bu test premium — tarifni yangilang");
  }

  async startAttempt(userId: string, testId: string, lang: string, mode?: string) {
    // [T7] isActive ham shart — o'chirib qo'yilgan test ID orqali boshlanmasin
    const test = await this.prisma.test.findFirst({
      where: { id: testId, isDeleted: false, isActive: true },
    });
    if (!test) throw new NotFoundException("Test topilmadi");
    // [T10] Mashq rejimi — statistikaga kirmaydi, izohlar darhol ochiladi
    const kind = mode === "practice" ? "practice" : test.kind;
    // [O3] Paywall resume'dan OLDIN tekshiriladi — obunasi tugagan foydalanuvchi
    // ochiq qolgan premium urinishga qaytib kira olmasin (ilgari FIX-1 resume'dan
    // KEYIN turgani uchun chetlab o'tilardi).
    await this.assertCanAccess(userId, test);
    // [T2] Mavjud in_progress urinish bo'lsa — yangisini ochmaymiz, O'SHANI qaytaramiz
    // (TMA swipe-down'da mehnat yo'qolmasin); muddati o'tgan bo'lsa avval yakunlaymiz.
    const existing = await this.prisma.attempt.findFirst({
      where: { userId, testId, status: "in_progress", kind },
      orderBy: { startedAt: "desc" },
    });
    if (existing) {
      const limit = kind === "practice" ? 0 : test.timeLimit; // [T10] mashqda deadline yo'q
      const dl = this.deadlineOf(existing.startedAt, limit);
      if (dl && Date.now() > dl.getTime() + DEADLINE_GRACE_MS) {
        await this.finalizeAttempt(existing.id);
      } else {
        return this.attemptPayload(existing, limit, lang, true);
      }
    }
    const attempt = await this.prisma.attempt.create({
      // [T8] per-attempt seed — savol/variant tartibi serverda fiksatsiya qilinadi
      data: {
        userId,
        testId,
        kind,
        status: "in_progress",
        meta: JSON.stringify({ seed: Math.floor(Math.random() * 2 ** 31) }),
      },
    });
    // [T10] Mashqda taymer bosimi yo'q
    return this.attemptPayload(attempt, kind === "practice" ? 0 : test.timeLimit, lang, false);
  }

  /**
   * [T2] Urinish payload'i — savollar + (resume'da) berilgan javoblar.
   * Javoblarda faqat allaqachon submit paytida oshkor bo'lgan isCorrect bor — adolatga mos.
   */
  private async attemptPayload(
    attempt: {
      id: string;
      testId: string | null;
      startedAt: Date;
      kind: string;
      meta: string | null;
    },
    timeLimit: number | null | undefined,
    lang: string,
    resumed: boolean,
  ) {
    const detail = await this.loadTestDetail(attempt.testId ?? "", lang);
    const deadline = this.deadlineOf(attempt.startedAt, timeLimit);
    // [T13] CBT rejimida javob to'g'riligi yakungacha oshkor qilinmaydi
    const reveal = !isCbtKind(attempt.kind);
    let answers: { questionId: string; optionId: string; isCorrect: boolean | null }[] = [];
    if (resumed) {
      const logs = await this.prisma.answerLog.findMany({
        where: { attemptId: attempt.id },
        orderBy: { answeredAt: "asc" },
      });
      const last = new Map<string, (typeof logs)[number]>();
      for (const a of logs) last.set(a.questionId, a); // asc — oxirgisi qoladi
      answers = [...last.values()]
        .filter((a) => a.optionId)
        .map((a) => ({
          questionId: a.questionId,
          optionId: a.optionId as string,
          isCorrect: reveal ? a.isCorrect : null,
        }));
    }
    // [T8] Seed bo'lsa savol/variant tartibi deterministik aralashtiriladi —
    // pozitsiya yodlash qadrsizlanadi, resume AYNAN shu tartibni qaytaradi.
    let questions = detail.questions;
    const seed = metaSeed(attempt.meta);
    if (seed != null) {
      const rnd = mulberry32(seed);
      questions = seededShuffle(questions, rnd).map((q, qi) => ({
        ...q,
        order: qi + 1,
        options: seededShuffle(q.options, rnd).map((o, oi) => ({ ...o, order: oi + 1 })),
      }));
    }
    return {
      attemptId: attempt.id,
      startedAt: attempt.startedAt,
      deadlineAt: deadline ? deadline.toISOString() : null,
      serverNow: new Date().toISOString(),
      resumed,
      answers,
      kind: attempt.kind,
      revealAnswers: reveal,
      ...detail,
      questions,
    };
  }

  /**
   * [T2] Foydalanuvchining aktiv (in_progress) urinishi — resume uchun.
   * Muddati o'tganlar lazy yakunlanadi; topilmasa null.
   */
  async activeAttempt(userId: string, lang: string) {
    const open = await this.prisma.attempt.findMany({
      where: { userId, status: "in_progress", testId: { not: null } },
      orderBy: { startedAt: "desc" },
      include: {
        test: {
          select: { timeLimit: true, isDeleted: true, isActive: true, tier: true, isDemo: true },
        },
      },
      take: 10,
    });
    for (const a of open) {
      if (!a.test || a.test.isDeleted || !a.test.isActive) continue;
      const limit = isPracticeKind(a.kind) ? 0 : a.test.timeLimit; // [T10]
      const dl = this.deadlineOf(a.startedAt, limit);
      if (dl && Date.now() > dl.getTime() + DEADLINE_GRACE_MS) {
        await this.finalizeAttempt(a.id);
        continue;
      }
      // [O3] Obunasi tugagan bo'lsa premium urinish resume taklifi qilinmaydi
      try {
        await this.assertCanAccess(userId, a.test);
      } catch {
        continue;
      }
      return this.attemptPayload(a, limit, lang, true);
    }
    return null;
  }

  /** [T1] timeLimit>0 bo'lsa deadline; aks holda null. */
  private deadlineOf(startedAt: Date, timeLimit: number | null | undefined): Date | null {
    if (!timeLimit || timeLimit <= 0) return null;
    return new Date(startedAt.getTime() + timeLimit * 60_000);
  }

  /**
   * [T6/T16] Yakuniy hisob — YAGONA semantika: har savol bo'yicha OXIRGI javob
   * (reviewAttempt bilan bir xil), faqat testning haqiqiy savollari sanaladi
   * (begona savol log'i score bermaydi). Skipped/passed ham shu yerdan.
   */
  private async computeFinish(attemptId: string) {
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: {
        answers: true,
        test: {
          select: {
            passScore: true,
            questions: { where: { isDeleted: false }, select: { id: true } },
          },
        },
      },
    });
    if (!attempt) throw new NotFoundException("Urinish topilmadi");
    // [T12] testId=null (mistakes/review) — savol to'plami meta'dan
    const validIds = attempt.testId
      ? new Set((attempt.test?.questions ?? []).map((q) => q.id))
      : new Set(metaQuestionIds(attempt.meta));
    const lastByQuestion = new Map<string, (typeof attempt.answers)[number]>();
    for (const a of attempt.answers) {
      if (validIds.size > 0 && !validIds.has(a.questionId)) continue;
      const prev = lastByQuestion.get(a.questionId);
      if (!prev || a.answeredAt > prev.answeredAt) lastByQuestion.set(a.questionId, a);
    }
    const answered = lastByQuestion.size;
    const total = validIds.size > 0 ? validIds.size : answered;
    const correct = [...lastByQuestion.values()].filter((a) => a.isCorrect).length;
    const percentage = computeScore(correct, total);
    const passThreshold = attempt.test?.passScore ?? 60;
    // [T19] Oldingi (haqiqiy) urinish bilan trend — birinchi urinishda halol null
    let previousPercentage: number | null = null;
    if (attempt.testId && !isPracticeKind(attempt.kind)) {
      const prev = await this.prisma.attempt.findFirst({
        where: {
          userId: attempt.userId,
          testId: attempt.testId,
          status: "completed",
          kind: { notIn: [...PRACTICE_KINDS] },
          startedAt: { lt: attempt.startedAt },
          id: { not: attempt.id },
        },
        orderBy: { startedAt: "desc" },
        select: { percentage: true },
      });
      previousPercentage = prev?.percentage ?? null;
    }
    return {
      attempt,
      result: {
        attemptId: attempt.id,
        testId: attempt.testId, // [T29] qayta urinish CTA uchun
        kind: attempt.kind, // [T12] client mashq natijasini verdiktsiz ko'rsatadi
        score: correct,
        total,
        percentage,
        skipped: Math.max(0, total - answered),
        passed: percentage >= passThreshold,
        passThreshold,
        certEligible: !isPracticeKind(attempt.kind) && percentage >= CERT_PASS_PERCENT, // mashqdan sertifikat yo'q
        previousPercentage, // [T19]
        certThreshold: CERT_PASS_PERCENT, // [T32] near-miss undovi uchun
        status: "completed" as const,
      },
    };
  }

  /** [T1] Yakunlash — idempotent: allaqachon completed bo'lsa qayta yozmaydi. */
  private async finalizeAttempt(attemptId: string) {
    const { attempt, result } = await this.computeFinish(attemptId);
    if (attempt.status === "in_progress") {
      await this.prisma.attempt.update({
        where: { id: attemptId },
        data: {
          status: "completed",
          finishedAt: new Date(),
          score: result.score,
          percentage: result.percentage,
        },
      });
      // [K2] CBT'da xato javoblar navbatga FAQAT shu yerda (imtihon yakunlangach)
      // qo'shiladi — imtihon paytida mashq orqali kalit sizib chiqmasin.
      if (isCbtKind(attempt.kind)) {
        const wrong = attempt.answers.filter((a) => !a.isCorrect);
        for (const a of wrong) {
          await this.enqueueReviewItem(attempt.userId, a.questionId);
        }
      }
      // [psycho] Birinchi real test yakunlangач bir marta profil-o'yin taklifi (best-effort).
      void this.maybePromptPsycho(attempt.userId, attempt.kind).catch(() => undefined);
    }
    return result;
  }

  /**
   * [psycho] Foydalanuvchini arxetip profil o'yiniga BIR marta taklif qiladi.
   * Gating: (1) mashq emas, (2) bu — userning 1-yakunlangan HAQIQIY testi,
   * (3) faol psycho o'yin mavjud, (4) telegramId bor. Best-effort: hech qachon tashlamaydi.
   */
  private async maybePromptPsycho(userId: string, kind: string): Promise<void> {
    try {
      if (process.env.PSYCHO_PROMPT_ENABLED === "0") return;
      if (isPracticeKind(kind)) return;
      const token = process.env.BOT_TOKEN;
      const webAppUrl = process.env.WEBAPP_URL;
      if (!token || !webAppUrl) return;

      // Faqat BIRINCHI real test (finalize idempotent → bu blok urinishga bir marta kiradi).
      const realCount = await this.prisma.attempt.count({
        where: { userId, status: "completed", kind: { notIn: [...PRACTICE_KINDS] } },
      });
      if (realCount !== 1) return;

      // Faol psycho o'yin bo'lmasa — dead-end taklif yubormaymiz.
      const hasPsycho = await this.prisma.simulator.count({
        where: { isDeleted: false, isActive: true, mode: "psycho" },
      });
      if (hasPsycho === 0) return;

      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { telegramId: true, language: true },
      });
      if (!user?.telegramId) return;

      const lang = user.language || "uz";
      const url = new URL(webAppUrl);
      url.searchParams.set("p", "psycho");
      const text = PSYCHO_PROMPT_TEXT[lang] ?? PSYCHO_PROMPT_TEXT.uz;
      const btn = PSYCHO_PROMPT_BTN[lang] ?? PSYCHO_PROMPT_BTN.uz;

      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: user.telegramId,
          text,
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: [[{ text: btn, web_app: { url: url.toString() } }]] },
        }),
      });
    } catch (e) {
      logger.warn("psycho prompt yuborilmadi", { err: (e as Error).message });
    }
  }

  /** Javob — server to'g'ri/xatoni HISOBLAYDI (client is_correct yubormaydi) */
  async answer(
    userId: string,
    attemptId: string,
    questionId: string,
    optionId: string,
    lang = "uz",
  ) {
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: { test: { select: { timeLimit: true } } },
    });
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    if (attempt.status !== "in_progress") throw new BadRequestException("Urinish tugagan");
    // [T1] Deadline serverda: muddat (+grace) o'tgan bo'lsa javob QABUL QILINMAYDI,
    // urinish lazy yakunlanadi — client {expired} bilan natijaga o'tadi.
    // [T10] Mashq rejimlarida deadline yo'q.
    const deadline = isPracticeKind(attempt.kind)
      ? null
      : this.deadlineOf(attempt.startedAt, attempt.test?.timeLimit);
    if (deadline && Date.now() > deadline.getTime() + DEADLINE_GRACE_MS) {
      await this.finalizeAttempt(attemptId);
      return { isCorrect: false, expired: true };
    }
    // [T12] testId=null (mistakes/review) — savol sessiya to'plamiga kirishi shart
    if (!attempt.testId && !metaQuestionIds(attempt.meta).includes(questionId)) {
      throw new BadRequestException("Savol bu mashq sessiyasiga tegishli emas");
    }
    // [T6] Variant o'sha savolga, savol esa o'sha testga tegishli bo'lishi shart
    const option = await this.prisma.option.findFirst({
      where: {
        id: optionId,
        questionId,
        isDeleted: false,
        question: {
          isDeleted: false,
          ...(attempt.testId ? { testId: attempt.testId } : {}),
        },
      },
    });
    if (!option) throw new BadRequestException("Variant topilmadi");

    // [K1] JAVOB QULFI — server-adolatning yetishmayotgan qismi. Reveal rejimlarida
    // answer() isCorrect'ni oshkor qiladi, ya'ni orakl bo'lib xizmat qiladi. Qulfsiz
    // holda API'ga qayta-submit qilib kafolatlangan 100% olish mumkin edi. Endi:
    //   • ayni variant qayta yuborilsa — idempotent (T5 tarmoq-retry xavfsiz);
    //   • boshqa variant yuborilsa — reveal rejimida RAD ETILADI;
    //   • CBT'da (to'g'rilik yashirin) javobni o'zgartirish RUXSAT etiladi.
    const cbt = isCbtKind(attempt.kind);
    const prev = await this.prisma.answerLog.findUnique({
      where: { attemptId_questionId: { attemptId, questionId } },
    });
    if (prev) {
      if (prev.optionId === optionId) {
        return cbt
          ? { isCorrect: null, explanation: null }
          : {
              isCorrect: prev.isCorrect,
              explanation: await this.explanationOf(attempt.kind, questionId, lang),
            };
      }
      if (!cbt) throw new BadRequestException("Bu savolga allaqachon javob berilgan");
      await this.prisma.answerLog.update({
        where: { id: prev.id },
        data: { optionId, isCorrect: option.isCorrect, answeredAt: new Date() },
      });
    } else {
      await this.prisma.answerLog.create({
        data: { attemptId, questionId, optionId, isCorrect: option.isCorrect },
      });
    }

    // [T11/K2] Takrorlash navbati. CBT'da xato javob DARHOL navbatga tushsa,
    // foydalanuvchi imtihon tugamasdan "Takrorlash"/"Xatolar" mashqi orqali to'g'ri
    // javobni bilib olardi. Shu bois CBT'da enqueue finalizeAttempt()ga kechiktiriladi.
    if (attempt.kind === "review") {
      await this.updateReviewItem(userId, questionId, option.isCorrect);
    } else if (!option.isCorrect && !cbt) {
      await this.enqueueReviewItem(userId, questionId);
    }

    // [T13] CBT: to'g'rilik YAKUNGACHA yashirin — javob qabul qilindi, xolos
    if (cbt) return { isCorrect: null, explanation: null };
    return {
      isCorrect: option.isCorrect,
      explanation: await this.explanationOf(attempt.kind, questionId, lang),
    };
  }

  /** [T10] Izoh faqat mashq rejimlarida darhol oshkor bo'ladi (imtihonda — review'da). */
  private async explanationOf(
    kind: string,
    questionId: string,
    lang: string,
  ): Promise<string | null> {
    if (!isPracticeKind(kind)) return null;
    const qt = await this.prisma.questionTranslation.findMany({ where: { questionId } });
    return tr(qt, lang)?.explanation ?? null;
  }

  /** [T11] Xato javob berilgan savolni takrorlash navbatiga qo'shish (bor bo'lsa — jonlantirish). */
  private async enqueueReviewItem(userId: string, questionId: string) {
    await this.prisma.reviewItem.upsert({
      where: { userId_questionId: { userId, questionId } },
      create: { userId, questionId },
      // Qayta xato: zinapoya boshiga, darhol takrorlanadi; suspended saqlanadi (leech ongli holat)
      update: { stage: 0, dueAt: new Date() },
    });
  }

  /**
   * [T11] Review sessiyasidagi javob: to'g'ri → stage+1 va keyingi muddat (1/3/7/16 kun),
   * TURLI kunlarda REVIEW_GRADUATE_DAYS marta to'g'ri bo'lsa — navbatdan chiqadi.
   * Xato → stage=0, lapse+1; LEECH_LAPSES'ga yetsa suspended (leech, T14).
   */
  private async updateReviewItem(userId: string, questionId: string, isCorrect: boolean) {
    const item = await this.prisma.reviewItem.findUnique({
      where: { userId_questionId: { userId, questionId } },
    });
    if (!item) return;
    if (isCorrect) {
      const today = new Date().toISOString().slice(0, 10);
      const lastDay = item.lastCorrectAt?.toISOString().slice(0, 10);
      const correctDays = item.correctDays + (lastDay === today ? 0 : 1);
      if (correctDays >= REVIEW_GRADUATE_DAYS) {
        await this.prisma.reviewItem.delete({ where: { id: item.id } });
        return;
      }
      const stage = Math.min(item.stage + 1, REVIEW_LADDER_DAYS.length - 1);
      await this.prisma.reviewItem.update({
        where: { id: item.id },
        data: {
          stage,
          correctDays,
          lastCorrectAt: new Date(),
          dueAt: new Date(Date.now() + REVIEW_LADDER_DAYS[stage] * 24 * 3600_000),
        },
      });
    } else {
      const lapses = item.lapses + 1;
      await this.prisma.reviewItem.update({
        where: { id: item.id },
        data: {
          stage: 0,
          lapses,
          dueAt: new Date(Date.now() + 24 * 3600_000),
          suspended: lapses >= LEECH_LAPSES, // [T14] leech — o'qishga yo'naltiriladi
        },
      });
    }
  }

  async finish(userId: string, attemptId: string) {
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      select: { userId: true },
    });
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    return this.finalizeAttempt(attemptId);
  }

  async result(userId: string, attemptId: string) {
    const attempt = await this.prisma.attempt.findUnique({ where: { id: attemptId } });
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    return {
      attemptId: attempt.id,
      score: attempt.score,
      percentage: attempt.percentage,
      status: attempt.status,
      startedAt: attempt.startedAt,
      finishedAt: attempt.finishedAt,
    };
  }

  /**
   * Urinishni per-savol ko'rib chiqish — savol matni + tanlagan variant + to'g'ri
   * variant + qoldirilgan (skipped) holati. FAQAT `status==="completed"` bo'lganda
   * (adolat: to'g'ri javob faqat tugagandan keyin oshkor — xuddi answer() kabi).
   */
  async reviewAttempt(userId: string, attemptId: string, lang: string) {
    const questionInclude = {
      translations: true,
      topic: { include: { translations: true } }, // [T17] mavzu kesimi
      options: {
        where: { isDeleted: false },
        orderBy: { order: "asc" as const },
        include: { translations: true },
      },
    };
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: {
        answers: true,
        test: {
          include: {
            translations: true,
            questions: {
              where: { isDeleted: false },
              orderBy: { order: "asc" },
              include: questionInclude,
            },
          },
        },
      },
    });
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    if (attempt.status !== "completed") {
      throw new BadRequestException("Urinish hali yakunlanmagan");
    }
    // [T12] testId=null (mistakes/review) — savollar meta to'plamidan yuklanadi
    let questionEntities = attempt.test?.questions ?? [];
    if (!attempt.testId) {
      const ids = metaQuestionIds(attempt.meta);
      questionEntities = ids.length
        ? await this.prisma.question.findMany({
            where: { id: { in: ids } },
            include: questionInclude,
          })
        : [];
      // meta tartibini saqlaymiz
      const orderOf = new Map(ids.map((id, ix) => [id, ix]));
      questionEntities.sort((a, b) => (orderOf.get(a.id) ?? 0) - (orderOf.get(b.id) ?? 0));
    }
    // Har savol bo'yicha oxirgi javob (bir savolga bir necha marta javob berilishi
    // nazariy jihatdan mumkin — oxirgisi hisobga olinadi, xuddi finish() kabi).
    const lastByQuestion = new Map<string, (typeof attempt.answers)[number]>();
    for (const a of attempt.answers) {
      const prev = lastByQuestion.get(a.questionId);
      if (!prev || a.answeredAt > prev.answeredAt) lastByQuestion.set(a.questionId, a);
    }
    const questions = questionEntities.map((q, ix) => {
      const log = lastByQuestion.get(q.id);
      const yourOption = log?.optionId ? q.options.find((o) => o.id === log.optionId) : undefined;
      const correctOption = q.options.find((o) => o.isCorrect);
      const qtr = tr(q.translations, lang);
      return {
        questionId: q.id,
        content: qtr?.content ?? "",
        // [T10] izoh — yakunlangan urinish tahlilida har doim (bo'lsa)
        explanation: qtr?.explanation ?? null,
        // [T17] mavzu (bo'lsa)
        topicId: q.topicId,
        topicName: q.topic ? (tr(q.topic.translations, lang)?.name ?? null) : null,
        order: attempt.testId ? q.order : ix + 1,
        points: q.points,
        skipped: !log,
        yourOptionId: log?.optionId ?? null,
        yourText: yourOption ? (tr(yourOption.translations, lang)?.text ?? "") : null,
        isCorrect: log?.isCorrect ?? false,
        correctOptionId: correctOption?.id ?? null,
        correctText: correctOption ? (tr(correctOption.translations, lang)?.text ?? "") : null,
      };
    });
    // [T17] Mavzu kesimida natija — faqat REAL topic biriktirilgan savollar (fabrikatsiya yo'q)
    const topicAgg = new Map<
      string,
      { topicId: string; name: string; total: number; correct: number }
    >();
    for (const q of questions) {
      if (!q.topicId || !q.topicName) continue;
      const agg = topicAgg.get(q.topicId) ?? {
        topicId: q.topicId,
        name: q.topicName,
        total: 0,
        correct: 0,
      };
      agg.total += 1;
      if (q.isCorrect) agg.correct += 1;
      topicAgg.set(q.topicId, agg);
    }
    const byTopic = [...topicAgg.values()]
      .map((a) => ({ ...a, accuracy: computeScore(a.correct, a.total) }))
      .sort((a, b) => a.accuracy - b.accuracy);
    // [T16] Xulosa — computeFinish bilan BIR semantika (oxirgi javob, faqat test
    // savollari); TestResult va AttemptReview endi bitta raqamni ko'rsatadi.
    const totalQ = questions.length;
    const answered = questions.filter((q) => !q.skipped).length;
    const correct = questions.filter((q) => q.isCorrect).length;
    const percentage = computeScore(correct, totalQ);
    const passThreshold = attempt.test?.passScore ?? 60;
    return {
      attemptId: attempt.id,
      testId: attempt.testId, // [T29] review'dan qayta urinish uchun
      kind: attempt.kind,
      testTitle: tr(attempt.test?.translations ?? [], lang)?.title ?? "",
      summary: {
        score: correct,
        total: totalQ,
        percentage,
        skipped: totalQ - answered,
        passed: percentage >= passThreshold,
        passThreshold,
      },
      byTopic, // [T17]
      questions,
    };
  }

  /**
   * [T33] Natijani Telegram'da ulashish — server-tayyorlangan (soxtalashtirib
   * bo'lmaydigan) karta: savePreparedInlineMessage → client shareMessage(id).
   * Faqat yakunlangan HAQIQIY (practice bo'lmagan) urinishlar.
   */
  async shareResult(userId: string, attemptId: string, lang: string) {
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: {
        test: { include: { translations: true } },
        user: { select: { telegramId: true } },
      },
    });
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    if (attempt.status !== "completed") throw new BadRequestException("Urinish yakunlanmagan");
    if (isPracticeKind(attempt.kind)) throw new BadRequestException("Mashq natijasi ulashilmaydi");
    const { result } = await this.computeFinish(attemptId);
    const title = tr(attempt.test?.translations ?? [], lang)?.title ?? "Test";
    const botUser = process.env.BOT_USERNAME || "OliyMatematikaTVbot";
    const passedMark = result.passed ? " ✅" : "";
    const text =
      `📊 <b>Oliy Matematika TV</b> — "${title}"\n` +
      `Natija: <b>${result.score}/${result.total}</b> (${result.percentage}%)${passedMark}\n\n` +
      `🎓 Attestatsiyaga tayyorgarlik: https://t.me/${botUser}`;
    const token = process.env.BOT_TOKEN;
    if (!token) throw new BadRequestException("Ulashish sozlanmagan");
    const resp = await fetch(`https://api.telegram.org/bot${token}/savePreparedInlineMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        user_id: Number(attempt.user.telegramId),
        result: {
          type: "article",
          id: attemptId.slice(0, 32),
          title: "Oliy Matematika TV natijasi",
          input_message_content: { message_text: text, parse_mode: "HTML" },
        },
        allow_user_chats: true,
        allow_group_chats: true,
        allow_channel_chats: true,
      }),
    });
    const json = (await resp.json()) as {
      ok: boolean;
      result?: { id: string };
      description?: string;
    };
    if (!json.ok || !json.result) {
      throw new BadRequestException("Ulashish kartasini tayyorlab bo'lmadi");
    }
    return { preparedMessageId: json.result.id };
  }

  async myAttempts(userId: string) {
    const attempts = await this.prisma.attempt.findMany({
      where: { userId },
      orderBy: { startedAt: "desc" },
      take: 50,
      include: {
        test: { include: { translations: true, _count: { select: { questions: true } } } },
      },
    });
    return attempts.map((a) => ({
      attemptId: a.id,
      kind: a.kind, // [T12] client mashq qatorlarini belgilashi uchun
      // [PAST] testId=null (mistakes/review) → bo'sh: client i18n nomini qo'yadi
      testTitle: a.test ? (tr(a.test.translations, "uz")?.title ?? "") : "",
      score: a.score,
      total: a.test?._count.questions ?? 0,
      percentage: a.percentage,
      status: a.status,
      startedAt: a.startedAt,
      finishedAt: a.finishedAt,
    }));
  }
}
