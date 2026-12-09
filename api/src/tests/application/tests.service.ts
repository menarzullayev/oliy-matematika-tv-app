import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isPracticeKind, PRACTICE_KINDS } from "../../common/kinds";
import { logger } from "../../common/logger";
import {
  DEADLINE_GRACE_MS,
  LEECH_LAPSES,
  REVIEW_GRADUATE_DAYS,
  REVIEW_LADDER_DAYS,
  deadlineOf,
  interleaveByTopic,
  isCbtKind,
  metaQuestionIds,
  metaSeed,
  mulberry32,
  seededShuffle,
  tr,
} from "../domain/tests-rules";
import { computeScore } from "../domain/scoring";
import { PSYCHO_PROMPT_BTN, PSYCHO_PROMPT_TEXT } from "../domain/psycho-prompt";
import {
  TESTS_CACHE,
  TESTS_NOTIFIER,
  TESTS_REPOSITORY,
  type TestsAttemptRow,
  type TestsCache,
  type TestsNotifier,
  type TestsRepository,
} from "./tests.repository";

// [T16] Sertifikatga yaroqlilik chegarasi — certificates.service bilan BIR manba (env).
const CERT_PASS_PERCENT = Number(process.env.CERT_PASS_PERCENT ?? 60);

@Injectable()
export class TestsService {
  constructor(
    @Inject(TESTS_REPOSITORY) private readonly repo: TestsRepository,
    @Inject(TESTS_CACHE) private readonly cache: TestsCache,
    @Inject(TESTS_NOTIFIER) private readonly notifier: TestsNotifier,
  ) {}

  /** Test to'plamlari ro'yxati (jamlangan ko'rinish). */
  async listCollections(lang: string) {
    const rows = await this.repo.listCollectionsActive();
    return rows.map((c) => ({
      id: c.id,
      title: tr<any>(c.translations, lang)?.title ?? "",
      description: tr<any>(c.translations, lang)?.description ?? "",
      testCount: c._count.items,
    }));
  }

  /** Bitta to'plam detali — ichidagi (real, faol) testlar ro'yxati bilan. */
  async getCollection(id: string, lang: string) {
    const c = await this.repo.findCollectionDetail(id);
    if (!c) throw new NotFoundException("To'plam topilmadi");
    return {
      id: c.id,
      title: tr<any>(c.translations, lang)?.title ?? "",
      description: tr<any>(c.translations, lang)?.description ?? "",
      tests: c.items
        .filter((it: any) => !it.test.isDeleted && it.test.isActive)
        .map((it: any) => ({
          id: it.test.id,
          title: tr<any>(it.test.translations, lang)?.title ?? "",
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
    return this.cache.cached(`tests:list:${lang}`, 60, async () => {
      const tests = await this.repo.listActiveTests();
      return tests.map((t) => ({
        id: t.id,
        title: tr<any>(t.translations, lang)?.title ?? "",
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
    const test = await this.repo.findTestAccess(id);
    if (!test) throw new NotFoundException("Test topilmadi");
    const gated = test.tier !== "free" && !test.isDemo;
    if (!test.isActive || gated) {
      const u = await this.repo.findUserAccess(userId);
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
    const test = await this.repo.findTestDetail(id);
    if (!test) throw new NotFoundException("Test topilmadi");
    return {
      id: test.id,
      title: tr<any>(test.translations, lang)?.title ?? "",
      timeLimit: test.timeLimit,
      questions: test.questions.map((q: any) => ({
        id: q.id,
        content: tr<any>(q.translations, lang)?.content ?? "",
        points: q.points,
        order: q.order,
        type: q.type,
        options: q.options.map((o: any) => ({
          id: o.id,
          text: tr<any>(o.translations, lang)?.text ?? "",
          order: o.order,
        })),
      })),
    };
  }

  /** [O3] Paywall — fail-closed: pullik (demo bo'lmagan) testga faqat premium/admin. */
  private async assertCanAccess(userId: string, test: { tier: string; isDemo: boolean }) {
    if (test.tier === "free" || test.isDemo) return;
    const u = await this.repo.findUserAccess(userId);
    const allowed = u?.role === "admin" || u?.role === "superadmin" || u?.isPremium === true;
    if (!allowed) throw new ForbiddenException("Bu test premium — tarifni yangilang");
  }

  async startAttempt(userId: string, testId: string, lang: string, mode?: string) {
    // [T7] isActive ham shart — o'chirib qo'yilgan test ID orqali boshlanmasin
    const test = await this.repo.findActiveTestForStart(testId);
    if (!test) throw new NotFoundException("Test topilmadi");
    // [T10] Mashq rejimi — statistikaga kirmaydi, izohlar darhol ochiladi
    const kind = mode === "practice" ? "practice" : test.kind;
    // [O3] Paywall resume'dan OLDIN tekshiriladi — obunasi tugagan foydalanuvchi
    // ochiq qolgan premium urinishga qaytib kira olmasin (ilgari FIX-1 resume'dan
    // KEYIN turgani uchun chetlab o'tilardi).
    await this.assertCanAccess(userId, test);
    // [T2] Mavjud in_progress urinish bo'lsa — yangisini ochmaymiz, O'SHANI qaytaramiz
    // (TMA swipe-down'da mehnat yo'qolmasin); muddati o'tgan bo'lsa avval yakunlaymiz.
    // R7: find-then-create is not atomic; two parallel starts create two attempts (kept as is).
    const existing = await this.repo.findOpenAttempt(userId, testId, kind);
    if (existing) {
      const limit = kind === "practice" ? 0 : test.timeLimit; // [T10] mashqda deadline yo'q
      const dl = deadlineOf(existing.startedAt, limit);
      if (dl && Date.now() > dl.getTime() + DEADLINE_GRACE_MS) {
        await this.finalizeAttempt(existing.id);
      } else {
        return this.attemptPayload(existing, limit, lang, true);
      }
    }
    const attempt = await this.repo.createAttempt({
      // [T8] per-attempt seed — savol/variant tartibi serverda fiksatsiya qilinadi
      userId,
      testId,
      kind,
      status: "in_progress",
      meta: JSON.stringify({ seed: Math.floor(Math.random() * 2 ** 31) }),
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
    const deadline = deadlineOf(attempt.startedAt, timeLimit);
    // [T13] CBT rejimida javob to'g'riligi yakungacha oshkor qilinmaydi
    const reveal = !isCbtKind(attempt.kind);
    let answers: { questionId: string; optionId: string; isCorrect: boolean | null }[] = [];
    if (resumed) {
      const logs = await this.repo.listAnswerLogsForAttempt(attempt.id);
      const last = new Map<string, (typeof logs)[number]>();
      for (const a of logs) last.set(a.questionId, a); // asc — oxirgisi qoladi
      answers = [...last.values()]
        .filter((a) => a.optionId)
        .map((a) => ({
          questionId: a.questionId,
          optionId: a.optionId!,
          isCorrect: reveal ? a.isCorrect : null,
        }));
    }
    // [T8] Seed bo'lsa savol/variant tartibi deterministik aralashtiriladi —
    // pozitsiya yodlash qadrsizlanadi, resume AYNAN shu tartibni qaytaradi.
    let questions: any[] = detail.questions;
    const seed = metaSeed(attempt.meta);
    if (seed != null) {
      const rnd = mulberry32(seed);
      questions = seededShuffle<any>(questions, rnd).map((q: any, qi: number) => ({
        ...q,
        order: qi + 1,
        options: seededShuffle<any>(q.options, rnd).map((o: any, oi: number) => ({
          ...o,
          order: oi + 1,
        })),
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
    const open = await this.repo.findOpenAttemptsWithTest(userId);
    for (const a of open) {
      if (!a.test || a.test.isDeleted || !a.test.isActive) continue;
      const limit = isPracticeKind(a.kind) ? 0 : a.test.timeLimit; // [T10]
      const dl = deadlineOf(a.startedAt, limit);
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

  /**
   * [T6/T16] Yakuniy hisob — YAGONA semantika: har savol bo'yicha OXIRGI javob
   * (reviewAttempt bilan bir xil), faqat testning haqiqiy savollari sanaladi
   * (begona savol log'i score bermaydi). Skipped/passed ham shu yerdan.
   */
  private async computeFinish(attemptId: string) {
    const attempt = await this.repo.findAttemptForFinish(attemptId);
    if (!attempt) throw new NotFoundException("Urinish topilmadi");
    // [T12] testId=null (mistakes/review) — savol to'plami meta'dan
    const validIds = attempt.testId
      ? new Set((attempt.test?.questions ?? []).map((q: { id: string }) => q.id))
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
      const prev = await this.repo.findPreviousCompleted({
        userId: attempt.userId,
        testId: attempt.testId,
        beforeStartedAt: attempt.startedAt,
        excludeId: attempt.id,
        excludedKinds: [...PRACTICE_KINDS],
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
      // R9: the status check above is in memory; the update has no status condition; kept as is.
      await this.repo.finalizeAttempt(attemptId, {
        finishedAt: new Date(),
        score: result.score,
        percentage: result.percentage,
      });
      // [K2] CBT'da xato javoblar navbatga FAQAT shu yerda (imtihon yakunlangach)
      // qo'shiladi — imtihon paytida mashq orqali kalit sizib chiqmasin.
      if (isCbtKind(attempt.kind)) {
        const wrong = attempt.answers.filter((a: { isCorrect: boolean }) => !a.isCorrect);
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
      const realCount = await this.repo.countRealCompletedAttempts(userId);
      if (realCount !== 1) return;

      // Faol psycho o'yin bo'lmasa — dead-end taklif yubormaymiz.
      const hasPsycho = await this.repo.countPsychoSimulators();
      if (hasPsycho === 0) return;

      const user = await this.repo.findUserAccess(userId);
      if (!user?.telegramId) return;

      const lang = user.language || "uz";
      const url = new URL(webAppUrl);
      url.searchParams.set("p", "psycho");
      const text = PSYCHO_PROMPT_TEXT[lang] ?? PSYCHO_PROMPT_TEXT.uz;
      const btn = PSYCHO_PROMPT_BTN[lang] ?? PSYCHO_PROMPT_BTN.uz;

      await this.notifier.sendPsychoPrompt({
        chatId: user.telegramId,
        text,
        buttonText: btn,
        url: url.toString(),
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
    const attempt = await this.repo.findAttemptForAnswer(attemptId);
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    if (attempt.status !== "in_progress") throw new BadRequestException("Urinish tugagan");
    // [T1] Deadline serverda: muddat (+grace) o'tgan bo'lsa javob QABUL QILINMAYDI,
    // urinish lazy yakunlanadi — client {expired} bilan natijaga o'tadi.
    // [T10] Mashq rejimlarida deadline yo'q.
    const deadline = isPracticeKind(attempt.kind)
      ? null
      : deadlineOf(attempt.startedAt, attempt.test?.timeLimit);
    if (deadline && Date.now() > deadline.getTime() + DEADLINE_GRACE_MS) {
      await this.finalizeAttempt(attemptId);
      return { isCorrect: false, expired: true };
    }
    // [T12] testId=null (mistakes/review) — savol sessiya to'plamiga kirishi shart
    if (!attempt.testId && !metaQuestionIds(attempt.meta).includes(questionId)) {
      throw new BadRequestException("Savol bu mashq sessiyasiga tegishli emas");
    }
    // [T6] Variant o'sha savolga, savol esa o'sha testga tegishli bo'lishi shart
    const option = await this.repo.findOption({
      optionId,
      questionId,
      testId: attempt.testId,
    });
    if (!option) throw new BadRequestException("Variant topilmadi");

    // [K1] JAVOB QULFI — server-adolatning yetishmayotgan qismi. Reveal rejimlarida
    // answer() isCorrect'ni oshkor qiladi, ya'ni orakl bo'lib xizmat qiladi. Qulfsiz
    // holda API'ga qayta-submit qilib kafolatlangan 100% olish mumkin edi. Endi:
    //   • ayni variant qayta yuborilsa — idempotent (T5 tarmoq-retry xavfsiz);
    //   • boshqa variant yuborilsa — reveal rejimida RAD ETILADI;
    //   • CBT'da (to'g'rilik yashirin) javobni o'zgartirish RUXSAT etiladi.
    const cbt = isCbtKind(attempt.kind);
    // R8: find-then-create without a transaction; a parallel answer for the same question is not caught; kept as is.
    const prev = await this.repo.findAnswerLog(attemptId, questionId);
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
      await this.repo.updateAnswerLog(prev.id, {
        optionId,
        isCorrect: option.isCorrect,
        answeredAt: new Date(),
      });
    } else {
      await this.repo.createAnswerLog({
        attemptId,
        questionId,
        optionId,
        isCorrect: option.isCorrect,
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
    const qt = await this.repo.findQuestionExplanations(questionId);
    return tr<any>(qt, lang)?.explanation ?? null;
  }

  /** [T11] Xato javob berilgan savolni takrorlash navbatiga qo'shish (bor bo'lsa — jonlantirish). */
  private async enqueueReviewItem(userId: string, questionId: string) {
    // Qayta xato: zinapoya boshiga, darhol takrorlanadi; suspended saqlanadi (leech ongli holat)
    await this.repo.upsertReviewItem(userId, questionId, { stage: 0, dueAt: new Date() });
  }

  /**
   * [T11] Review sessiyasidagi javob: to'g'ri → stage+1 va keyingi muddat (1/3/7/16 kun),
   * TURLI kunlarda REVIEW_GRADUATE_DAYS marta to'g'ri bo'lsa — navbatdan chiqadi.
   * Xato → stage=0, lapse+1; LEECH_LAPSES'ga yetsa suspended (leech, T14).
   */
  private async updateReviewItem(userId: string, questionId: string, isCorrect: boolean) {
    const item = await this.repo.findReviewItem(userId, questionId);
    if (!item) return;
    if (isCorrect) {
      const today = new Date().toISOString().slice(0, 10);
      const lastDay = item.lastCorrectAt?.toISOString().slice(0, 10);
      const correctDays = item.correctDays + (lastDay === today ? 0 : 1);
      if (correctDays >= REVIEW_GRADUATE_DAYS) {
        await this.repo.deleteReviewItem(item.id);
        return;
      }
      const stage = Math.min(item.stage + 1, REVIEW_LADDER_DAYS.length - 1);
      await this.repo.updateReviewItem(item.id, {
        stage,
        correctDays,
        lastCorrectAt: new Date(),
        dueAt: new Date(Date.now() + REVIEW_LADDER_DAYS[stage] * 24 * 3600_000),
      });
    } else {
      const lapses = item.lapses + 1;
      await this.repo.updateReviewItem(item.id, {
        stage: 0,
        lapses,
        dueAt: new Date(Date.now() + 24 * 3600_000),
        suspended: lapses >= LEECH_LAPSES, // [T14] leech — o'qishga yo'naltiriladi
      });
    }
  }

  async finish(userId: string, attemptId: string) {
    const attempt = await this.repo.findAttemptOwner(attemptId);
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    return this.finalizeAttempt(attemptId);
  }

  async result(userId: string, attemptId: string) {
    const attempt = await this.repo.findAttempt(attemptId);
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
    const attempt = await this.repo.findAttemptForReview(attemptId);
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    if (attempt.status !== "completed") {
      throw new BadRequestException("Urinish hali yakunlanmagan");
    }
    // [T12] testId=null (mistakes/review) — savollar meta to'plamidan yuklanadi
    let questionEntities = attempt.test?.questions ?? [];
    if (!attempt.testId) {
      const ids = metaQuestionIds(attempt.meta);
      questionEntities = ids.length ? await this.repo.findQuestionsWithOptions(ids) : [];
      // meta tartibini saqlaymiz
      const orderOf = new Map(ids.map((id, ix) => [id, ix]));
      questionEntities.sort(
        (a: any, b: any) => (orderOf.get(a.id) ?? 0) - (orderOf.get(b.id) ?? 0),
      );
    }
    // Har savol bo'yicha oxirgi javob (bir savolga bir necha marta javob berilishi
    // nazariy jihatdan mumkin — oxirgisi hisobga olinadi, xuddi finish() kabi).
    const lastByQuestion = new Map<string, (typeof attempt.answers)[number]>();
    for (const a of attempt.answers) {
      const prev = lastByQuestion.get(a.questionId);
      if (!prev || a.answeredAt > prev.answeredAt) lastByQuestion.set(a.questionId, a);
    }
    const questions = questionEntities.map((q: any, ix: number) => {
      const log = lastByQuestion.get(q.id);
      const yourOption = log?.optionId
        ? q.options.find((o: any) => o.id === log.optionId)
        : undefined;
      const correctOption = q.options.find((o: any) => o.isCorrect);
      const qtr = tr<any>(q.translations, lang);
      return {
        questionId: q.id,
        content: qtr?.content ?? "",
        // [T10] izoh — yakunlangan urinish tahlilida har doim (bo'lsa)
        explanation: qtr?.explanation ?? null,
        // [T17] mavzu (bo'lsa)
        topicId: q.topicId,
        topicName: q.topic ? (tr<any>(q.topic.translations, lang)?.name ?? null) : null,
        order: attempt.testId ? q.order : ix + 1,
        points: q.points,
        skipped: !log,
        yourOptionId: log?.optionId ?? null,
        yourText: yourOption ? (tr<any>(yourOption.translations, lang)?.text ?? "") : null,
        isCorrect: log?.isCorrect ?? false,
        correctOptionId: correctOption?.id ?? null,
        correctText: correctOption ? (tr<any>(correctOption.translations, lang)?.text ?? "") : null,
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
    const answered = questions.filter((q: any) => !q.skipped).length;
    const correct = questions.filter((q: any) => q.isCorrect).length;
    const percentage = computeScore(correct, totalQ);
    const passThreshold = attempt.test?.passScore ?? 60;
    return {
      attemptId: attempt.id,
      testId: attempt.testId, // [T29] review'dan qayta urinish uchun
      kind: attempt.kind,
      testTitle: tr<any>(attempt.test?.translations ?? [], lang)?.title ?? "",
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
    const attempt = await this.repo.findAttemptForShare(attemptId);
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    if (attempt.status !== "completed") throw new BadRequestException("Urinish yakunlanmagan");
    if (isPracticeKind(attempt.kind)) throw new BadRequestException("Mashq natijasi ulashilmaydi");
    const { result } = await this.computeFinish(attemptId);
    const title = tr<any>(attempt.test?.translations ?? [], lang)?.title ?? "Test";
    const botUser = process.env.BOT_USERNAME || "OliyMatematikaTVbot";
    const passedMark = result.passed ? " ✅" : "";
    const text =
      `📊 <b>Oliy Matematika TV</b> — "${title}"\n` +
      `Natija: <b>${result.score}/${result.total}</b> (${result.percentage}%)${passedMark}\n\n` +
      `🎓 Attestatsiyaga tayyorgarlik: https://t.me/${botUser}`;
    const token = process.env.BOT_TOKEN;
    if (!token) throw new BadRequestException("Ulashish sozlanmagan");
    const resp = await this.notifier.savePreparedResult({
      userId: Number(attempt.user.telegramId),
      resultId: attemptId.slice(0, 32),
      text,
    });
    if (!resp.ok) {
      throw new BadRequestException("Ulashish kartasini tayyorlab bo'lmadi");
    }
    return { preparedMessageId: resp.id };
  }

  async myAttempts(userId: string) {
    const attempts = await this.repo.listRecentAttempts(userId);
    return attempts.map((a) => ({
      attemptId: a.id,
      kind: a.kind, // [T12] client mashq qatorlarini belgilashi uchun
      // [PAST] testId=null (mistakes/review) → bo'sh: client i18n nomini qo'yadi
      testTitle: a.test ? (tr<any>(a.test.translations, "uz")?.title ?? "") : "",
      score: a.score,
      total: a.test?._count.questions ?? 0,
      percentage: a.percentage,
      status: a.status,
      startedAt: a.startedAt,
      finishedAt: a.finishedAt,
    }));
  }
}

export type { TestsAttemptRow };
