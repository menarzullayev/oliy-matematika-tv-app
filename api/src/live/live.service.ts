import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { addScore, pointsForAnswer, rankLeaderboard, scoreSelection } from "./scoring";

function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

function tr<T extends { lang: string }>(arr: T[], lang: string): T | undefined {
  return arr.find((x) => x.lang === lang) ?? arr.find((x) => x.lang === "uz") ?? arr[0];
}

function parseIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const val = JSON.parse(raw) as unknown;
    return Array.isArray(val)
      ? (val as unknown[]).filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

@Injectable()
export class LiveService {
  constructor(private readonly prisma: PrismaService) {}

  /** Eng dolzarb sessiya (active > scheduled > finished, eng yangisi) + ishtirokchilar soni. */
  private async sessionInfo(
    liveTestId: string,
  ): Promise<{ status: string | null; participantCount: number }> {
    const session = await this.prisma.liveSession.findFirst({
      where: { liveTestId, status: { in: ["scheduled", "active", "finished"] } },
      orderBy: { createdAt: "desc" },
    });
    if (!session) return { status: null, participantCount: 0 };
    const participantCount = await this.prisma.liveParticipant.count({
      where: { sessionId: session.id },
    });
    return { status: session.status, participantCount };
  }

  /** Faol/rejalashtirilgan jonli testlar ro'yxati (i18n) — real sessiya holati + ishtirokchi soni. */
  async list(lang: string) {
    const tests = await this.prisma.liveTest.findMany({
      where: { isDeleted: false, isActive: true },
      include: { translations: true },
      orderBy: [{ scheduledTime: "asc" }, { createdAt: "desc" }],
    });
    return Promise.all(
      tests.map(async (t) => {
        const info = await this.sessionInfo(t.id);
        return {
          id: t.id,
          name: tr(t.translations, lang)?.name ?? "",
          description: tr(t.translations, lang)?.description ?? "",
          scheduledTime: t.scheduledTime,
          timeLimitMinutes: t.timeLimitMinutes,
          basePoints: t.basePoints,
          tier: t.tier,
          isPremium: t.isPremium,
          questionCount: parseIds(t.questionIds).length,
          perQuestionSeconds: t.perQuestionSeconds,
          sessionStatus: info.status,
          participantCount: info.participantCount,
        };
      }),
    );
  }

  /** Jonli test detali — SAVOL VARIANTLARIDA is_correct YO'Q (server-only). */
  async getLiveTest(id: string, lang: string) {
    const test = await this.prisma.liveTest.findFirst({
      where: { id, isDeleted: false },
      include: { translations: true },
    });
    if (!test) throw new NotFoundException("Jonli test topilmadi");
    const questionIds = parseIds(test.questionIds);
    const questions = await this.loadQuestions(questionIds, lang);
    const info = await this.sessionInfo(test.id);
    return {
      id: test.id,
      name: tr(test.translations, lang)?.name ?? "",
      description: tr(test.translations, lang)?.description ?? "",
      scheduledTime: test.scheduledTime,
      timeLimitMinutes: test.timeLimitMinutes,
      basePoints: test.basePoints,
      tier: test.tier,
      isPremium: test.isPremium,
      perQuestionSeconds: test.perQuestionSeconds,
      sessionStatus: info.status,
      participantCount: info.participantCount,
      questions,
    };
  }

  /** M1 Question'larni id massivi bo'yicha yuklaydi — is_correct YUBORILMAYDI. */
  private async loadQuestions(questionIds: string[], lang: string) {
    if (questionIds.length === 0) return [];
    const rows = await this.prisma.question.findMany({
      where: { id: { in: questionIds }, isDeleted: false },
      include: {
        translations: true,
        options: {
          where: { isDeleted: false },
          orderBy: { order: "asc" },
          include: { translations: true },
        },
      },
    });
    // questionIds tartibini saqlash.
    const byId = new Map(rows.map((q) => [q.id, q]));
    return questionIds
      .map((qid) => byId.get(qid))
      .filter((q): q is NonNullable<typeof q> => Boolean(q))
      .map((q) => ({
        id: q.id,
        content: tr(q.translations, lang)?.content ?? "",
        points: q.points,
        type: q.type, // single_choice | multi_select (is_correct YUBORILMAYDI)
        options: q.options.map((o) => ({
          id: o.id,
          text: tr(o.translations, lang)?.text ?? "",
          order: o.order,
        })),
      }));
  }

  /** Sessiyaga qo'shilish — bugungi active sessiyani oladi/yaratadi + ishtirokchi. */
  async join(userId: string, liveTestId: string) {
    const test = await this.prisma.liveTest.findFirst({
      where: { id: liveTestId, isDeleted: false, isActive: true },
    });
    if (!test) throw new NotFoundException("Jonli test topilmadi");

    // Ochiq (scheduled|active) sessiyani top yoki yarat.
    let session = await this.prisma.liveSession.findFirst({
      where: { liveTestId, status: { in: ["scheduled", "active"] } },
      orderBy: { createdAt: "desc" },
    });
    if (!session) {
      session = await this.prisma.liveSession.create({
        data: { liveTestId, status: "active" },
      });
    }

    const participant = await this.prisma.liveParticipant.upsert({
      where: { sessionId_userId: { sessionId: session.id, userId } },
      // [P5] Deadline'ni SERVER arm qiladi (birinchi savol) — client `question_view`
      // yubormasa ham per-savol muddat ishlaydi. Reconnect (update {}) deadline'ni
      // saqlaydi.
      create: { sessionId: session.id, userId, questionStartedAt: new Date() },
      update: {},
    });

    return {
      sessionId: session.id,
      liveTestId,
      status: session.status,
      participantId: participant.id,
      score: participant.score,
      isCompleted: participant.isCompleted,
    };
  }

  /**
   * Savolni ko'rsatishни server-tomonda belgilaydi — `perQuestionSeconds`
   * bo'lsa shu vaqtdan boshlab deadline hisoblanadi (answer()да tekshiriladi).
   * Ixtiyoriy (client chaqirmasa ham eski xatti-harakat saqlanadi).
   */
  async markQuestionView(userId: string, sessionId: string): Promise<void> {
    const participant = await this.prisma.liveParticipant.findUnique({
      where: { sessionId_userId: { sessionId, userId } },
    });
    if (!participant) return;
    await this.prisma.liveParticipant.update({
      where: { id: participant.id },
      data: { questionStartedAt: new Date() },
    });
  }

  /**
   * Javobni server-side baholaydi (M1 Option.isCorrect asosida) va ishtirokchi
   * ballini yangilaydi. is_correct javob YUBORILGANDAN KEYIN oshkor — adolatli.
   * `perQuestionSeconds` sozlangan bo'lsa — muddat o'tган javobga ball berilmaydi
   * (to'g'ri/xato haqiqati saqlanadi, faqat ball nolga teng — halol timeout).
   */
  async answer(
    userId: string,
    sessionId: string,
    questionId: string,
    optionIds: string | string[],
  ) {
    const session = await this.prisma.liveSession.findUnique({
      where: { id: sessionId },
      include: { liveTest: true },
    });
    if (!session) throw new NotFoundException("Sessiya topilmadi");
    if (session.status === "finished") throw new BadRequestException("Sessiya tugagan");

    const participant = await this.prisma.liveParticipant.findUnique({
      where: { sessionId_userId: { sessionId, userId } },
    });
    if (!participant) throw new ForbiddenException("Sessiyaga qo'shilmagansiz");

    const questionIds = parseIds(session.liveTest.questionIds);
    if (!questionIds.includes(questionId)) {
      throw new BadRequestException("Savol bu jonli testga tegishli emas");
    }
    const question = await this.prisma.question.findFirst({
      where: { id: questionId, isDeleted: false },
      include: { options: { where: { isDeleted: false }, select: { id: true, isCorrect: true } } },
    });
    if (!question) throw new BadRequestException("Savol topilmadi");
    // [REQ-004/EVID-038] Butun tanlov to'plami bitta atomik yuboriladi; server to'plamni to'liq solishtiradi.
    const sel = scoreSelection(question.type, optionIds, question.options);
    if (!sel.valid) throw new BadRequestException(sel.error);
    const option = { isCorrect: sel.isCorrect };
    const optionId = sel.ids.join(","); // LiveAnswer.optionId: tartiblangan id'lar (migratsiyasiz)

    const perQ = session.liveTest.perQuestionSeconds;
    const timedOut =
      !!perQ &&
      !!participant.questionStartedAt &&
      Date.now() - participant.questionStartedAt.getTime() > perQ * 1000;

    const delta = timedOut ? 0 : pointsForAnswer(option.isCorrect, session.liveTest.basePoints);

    // [O7] Idempotentlik DATA qatlamida: LiveAnswer create (unique) + atomik score
    // increment. Reconnect/2-tab bir savolni qayta ballab leaderboard'ni shishira
    // olmaydi. Takroriy → P2002 → oldingi holat qaytariladi.
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        await tx.liveAnswer.create({
          data: { sessionId, userId, questionId, optionId, isCorrect: option.isCorrect },
        });
        return tx.liveParticipant.update({
          where: { id: participant.id },
          // [P5] Keyingi savol deadline'ini SERVER arm qiladi (client question_view'siz).
          data: { score: { increment: delta }, questionStartedAt: new Date() },
        });
      });
      return { isCorrect: option.isCorrect, score: updated.score, timedOut };
    } catch (e) {
      if (isUniqueViolation(e)) {
        const prev = await this.prisma.liveAnswer.findUnique({
          where: { sessionId_userId_questionId: { sessionId, userId, questionId } },
        });
        const p = await this.prisma.liveParticipant.findUnique({ where: { id: participant.id } });
        return {
          isCorrect: prev?.isCorrect ?? option.isCorrect,
          score: p?.score ?? 0,
          timedOut,
          duplicate: true,
        };
      }
      throw e;
    }
  }

  /** Ishtirokchini tugatilgan deb belgilaydi. */
  async complete(userId: string, sessionId: string) {
    const participant = await this.prisma.liveParticipant.findUnique({
      where: { sessionId_userId: { sessionId, userId } },
    });
    if (!participant) throw new ForbiddenException("Sessiyaga qo'shilmagansiz");
    const updated = await this.prisma.liveParticipant.update({
      where: { id: participant.id },
      data: { isCompleted: true },
    });
    return { score: updated.score, isCompleted: updated.isCompleted };
  }

  /** Sessiya leaderboard'i (ball bo'yicha saralangan, rank bilan). */
  async leaderboard(sessionId: string) {
    const session = await this.prisma.liveSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException("Sessiya topilmadi");
    const rows = await this.prisma.liveParticipant.findMany({
      where: { sessionId },
      include: { user: true },
    });
    const ranked = rankLeaderboard(
      rows.map((p) => ({
        userId: p.userId,
        fullName: p.user.fullName,
        score: p.score,
        isCompleted: p.isCompleted,
      })),
    );
    return { sessionId, status: session.status, leaderboard: ranked };
  }

  /** Leaderboard'ni liveTestId bo'yicha (ochiq sessiya) qaytaradi (REST uchun). */
  async leaderboardByTest(liveTestId: string) {
    const session = await this.prisma.liveSession.findFirst({
      where: { liveTestId, status: { in: ["scheduled", "active", "finished"] } },
      orderBy: { createdAt: "desc" },
    });
    if (!session) return { sessionId: null, status: null, leaderboard: [] };
    return this.leaderboard(session.id);
  }

  /**
   * Sessiyani tugatadi. [Y3] FAQAT admin/superadmin qo'lda tugata oladi — ilgari
   * har autentifikatsiyalangan user istalgan sessiyani yopib, butun xonani
   * muzlatishi mumkin edi (grifing). Odatiy yopilish scheduler orqali (vaqt bo'yicha).
   */
  async endSession(userId: string, sessionId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (user?.role !== "admin" && user?.role !== "superadmin") {
      throw new ForbiddenException("Sessiyani faqat administrator tugatishi mumkin");
    }
    const session = await this.prisma.liveSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException("Sessiya topilmadi");
    await this.prisma.liveSession.update({
      where: { id: sessionId },
      data: { status: "finished", finishedAt: new Date() },
    });
    return this.leaderboard(sessionId);
  }
}
