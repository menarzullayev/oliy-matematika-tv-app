import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { botScore, duelWinner, pointsForAnswer, scoreSelection } from "./scoring";

/** Prisma unique-constraint (P2002) xatosimi — idempotentlik uchun. */
function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

const DUEL_BASE_POINTS = 100;
const DUEL_QUESTION_COUNT = 5;
const BOT_ACCURACY = 0.6;
// [O2] Matchmaking navbati TTL — heartbeat yo'q, eski (arvoh) navbatlar tozalanadi.
const QUEUE_TTL_MS = 60_000;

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
export class DuelService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Bot bilan duel boshlaydi. [P3] `opponentId` QABUL QILINMAYDI — ilgari roziliksiz
   * ixtiyoriy foydalanuvchini "raqib" qilib soxta g'alaba yaratish mumkin edi. Real
   * 1v1 faqat `joinQueue` orqali (ikkala tomon roziligi bilan) tuziladi.
   */
  async start(userId: string, opts: { liveTestId?: string; lang?: string } = {}) {
    const questionIds = await this.pickQuestionIds(opts.liveTestId);
    if (questionIds.length === 0) {
      throw new BadRequestException("Duel uchun savol yo'q");
    }

    const duel = await this.prisma.duel.create({
      data: {
        user1Id: userId,
        user2Id: null, // bot
        questionIds: JSON.stringify(questionIds),
        status: "active",
        // Bot fallback: raqib bali darhol hisoblanadi (server-side, ko'rinmas).
        score2: botScore(questionIds.length, DUEL_BASE_POINTS, BOT_ACCURACY),
      },
    });

    const questions = await this.loadQuestions(questionIds, opts.lang ?? "uz");
    return {
      duelId: duel.id,
      vsBot: true,
      opponentId: null,
      status: duel.status,
      basePoints: DUEL_BASE_POINTS,
      questions,
      // score2 (bot bali) client'ga oshkor QILINMAYDI — natijada ko'rinadi.
    };
  }

  /**
   * Real 1v1 matchmaking navbatiga qo'shiladi. Boshqa kutayotgan (topilmagan)
   * foydalanuvchi bo'lsa — DARHOL Duel yaratiladi (haqiqiy raqib, score2
   * BOT kabi oldindan hisoblanmaydi — har ikki tomon o'z answer() chaqiruvi
   * bilan yangilaydi). Topilmasa — navbatga qo'shiladi, keyin queueStatus
   * orqali poll qilinadi. Frontend timeout'da halol botga o'tadi (startDuel).
   */
  async joinQueue(userId: string, lang: string) {
    // [O2] Stale (arvoh) navbatlarni tozalash — heartbeat yo'q, eski yozuvlar
    // keyingi o'yinchini juftlab, arvoh raqib bilan soxta g'alaba yaratardi.
    await this.prisma.duelQueue.deleteMany({
      where: { matchedDuelId: null, createdAt: { lt: new Date(Date.now() - QUEUE_TTL_MS) } },
    });

    const existing = await this.prisma.duelQueue.findUnique({ where: { userId } });
    if (existing) {
      if (existing.matchedDuelId) {
        const dto = await this.buildDuelStartFor(existing.matchedDuelId, userId, lang);
        await this.prisma.duelQueue.deleteMany({ where: { userId } });
        return { matched: true, duel: dto };
      }
      return { matched: false, queued: true };
    }

    const other = await this.prisma.duelQueue.findFirst({
      where: { userId: { not: userId }, matchedDuelId: null },
      orderBy: { createdAt: "asc" },
    });

    if (other) {
      const questionIds = await this.pickQuestionIds();
      if (questionIds.length === 0) throw new BadRequestException("Duel uchun savol yo'q");
      // [O2] Atomik juftlash: duel yaratamiz va other'ni band qilamiz; agar
      // updateMany count===0 bo'lsa — boshqa jarayon uni allaqachon band qilgan
      // (race) → tranzaksiyani bekor qilamiz va o'zimizni navbatga qo'shamiz.
      const duel = await this.prisma
        .$transaction(async (tx) => {
          const created = await tx.duel.create({
            data: {
              user1Id: userId,
              user2Id: other.userId,
              questionIds: JSON.stringify(questionIds),
              status: "active",
            },
          });
          const claimed = await tx.duelQueue.updateMany({
            where: { userId: other.userId, matchedDuelId: null },
            data: { matchedDuelId: created.id },
          });
          if (claimed.count === 0) throw new Error("QUEUE_RACE");
          return created;
        })
        .catch((e: unknown) => {
          if (e instanceof Error && e.message === "QUEUE_RACE") return null;
          throw e;
        });
      if (duel) {
        const dto = await this.buildDuelStartFor(duel.id, userId, lang);
        return { matched: true, duel: dto };
      }
      // Race — other band bo'lib qoldi; o'zimizni navbatga qo'shamiz.
    }

    await this.prisma.duelQueue.create({ data: { userId, lang } });
    return { matched: false, queued: true };
  }

  /** Navbat holatini so'raydi (poll) — boshqa user topib, Duel yaratsa shu yerdan bilinadi. */
  async queueStatus(userId: string, lang: string) {
    const row = await this.prisma.duelQueue.findUnique({ where: { userId } });
    if (!row) return { matched: false, queued: false };
    if (row.matchedDuelId) {
      const dto = await this.buildDuelStartFor(row.matchedDuelId, userId, lang);
      await this.prisma.duelQueue.deleteMany({ where: { userId } });
      return { matched: true, duel: dto };
    }
    return { matched: false, queued: true };
  }

  /** Navbatdan chiqish (bekor qilish/timeout/unmount) — halol tozalash. */
  async leaveQueue(userId: string): Promise<{ left: boolean }> {
    await this.prisma.duelQueue.deleteMany({ where: { userId } });
    return { left: true };
  }

  /** DuelStart DTO'ni CHAQIRUVCHI nuqtai nazaridan quradi (opponentId/ism tomonga qarab farqlanadi). */
  private async buildDuelStartFor(duelId: string, forUserId: string, lang: string) {
    const duel = await this.prisma.duel.findUnique({
      where: { id: duelId },
      include: { user1: true, user2: true },
    });
    if (!duel) throw new NotFoundException("Duel topilmadi");
    const questionIds = parseIds(duel.questionIds);
    const questions = await this.loadQuestions(questionIds, lang);
    const isUser1 = duel.user1Id === forUserId;
    const opponentId = isUser1 ? duel.user2Id : duel.user1Id;
    const opponentName = isUser1 ? (duel.user2?.fullName ?? null) : duel.user1.fullName;
    return {
      duelId: duel.id,
      vsBot: false,
      opponentId,
      opponentName,
      status: duel.status,
      basePoints: DUEL_BASE_POINTS,
      questions,
    };
  }

  /** Duel javobini server-side baholaydi va user1 (chaqiruvchi) balini yangilaydi. */
  async answer(userId: string, duelId: string, questionId: string, optionIds: string | string[]) {
    const duel = await this.prisma.duel.findUnique({ where: { id: duelId } });
    if (!duel) throw new NotFoundException("Duel topilmadi");
    if (duel.status === "finished") throw new BadRequestException("Duel tugagan");
    const isUser1 = duel.user1Id === userId;
    const isUser2 = duel.user2Id === userId;
    if (!isUser1 && !isUser2) throw new ForbiddenException();

    const questionIds = parseIds(duel.questionIds);
    if (!questionIds.includes(questionId)) {
      throw new BadRequestException("Savol bu duelga tegishli emas");
    }
    const question = await this.prisma.question.findFirst({
      where: { id: questionId, isDeleted: false },
      include: { options: { where: { isDeleted: false }, select: { id: true, isCorrect: true } } },
    });
    if (!question) throw new BadRequestException("Savol topilmadi");
    // [REQ-004] Live bilan bir xil: to'plam atomik, aniq moslik (qisman ball yo'q).
    const sel = scoreSelection(question.type, optionIds, question.options);
    if (!sel.valid) throw new BadRequestException(sel.error);
    const option = { isCorrect: sel.isCorrect };
    const optionId = sel.ids.join(",");

    // [P8] O'rganish qatlami: javob berilgandan KEYIN izoh oshkor bo'ladi
    // (server-adolat saqlanadi — submitdan oldin emas). uz fallback.
    const qtr = await this.prisma.questionTranslation.findFirst({
      where: { questionId },
      orderBy: { lang: "asc" },
    });
    const explanation = qtr?.explanation ?? null;

    const field = isUser1 ? "score1" : "score2";
    const delta = pointsForAnswer(option.isCorrect, DUEL_BASE_POINTS);
    // [O6] Real duel'да raqib kimligi — gateway unga "javob berdi" broadcast qiladi.
    const opponentId = duel.user2Id ? (isUser1 ? duel.user2Id : duel.user1Id) : null;

    // [Y1] Idempotentlik DATA qatlamida: DuelAnswer create (unique) + atomik increment
    // bir tranzaksiyada. Takroriy javob (reconnect/2-tab/REST) → P2002 → oldingi
    // natija qaytariladi (ball QAYTA ballanmaydi). FIX-6 (per-socket Map) endi shu
    // DB kafolatining ustidagi tez-yo'l.
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        await tx.duelAnswer.create({
          data: { duelId, userId, questionId, optionId, isCorrect: option.isCorrect },
        });
        return tx.duel.update({
          where: { id: duelId },
          data: { [field]: { increment: delta } },
        });
      });
      return {
        isCorrect: option.isCorrect,
        score: isUser1 ? updated.score1 : updated.score2,
        opponentId,
        explanation,
      };
    } catch (e) {
      if (isUniqueViolation(e)) {
        const prev = await this.prisma.duelAnswer.findUnique({
          where: { duelId_userId_questionId: { duelId, userId, questionId } },
        });
        const d = await this.prisma.duel.findUnique({ where: { id: duelId } });
        return {
          isCorrect: prev?.isCorrect ?? option.isCorrect,
          score: isUser1 ? (d?.score1 ?? 0) : (d?.score2 ?? 0),
          opponentId,
          explanation,
          duplicate: true,
        };
      }
      throw e;
    }
  }

  /** Duelni tugatadi va natijani (g'olib) qaytaradi. */
  async finish(userId: string, duelId: string) {
    const duel = await this.prisma.duel.findUnique({ where: { id: duelId } });
    if (!duel) throw new NotFoundException("Duel topilmadi");
    if (duel.user1Id !== userId && duel.user2Id !== userId) throw new ForbiddenException();
    if (duel.status !== "finished") {
      // [P2] Real 1v1'da duel FAQAT ikkala tomon barcha savollarga javob bergач
      // "finished" bo'ladi — aks holda tez tugatgan o'yinchi raqib javoblarини
      // muzlatib qo'yardi. Bot-duelda esa darhol yakunlanadi. Har holda chaqiruvchi
      // o'z natijasini ko'radi (buildResult joriy ballni qaytaradi).
      if (duel.user2Id) {
        const qCount = parseIds(duel.questionIds).length;
        const grouped = await this.prisma.duelAnswer.groupBy({
          by: ["userId"],
          where: { duelId },
          _count: { _all: true },
        });
        const answered = (uid: string) => grouped.find((g) => g.userId === uid)?._count._all ?? 0;
        const bothDone = answered(duel.user1Id) >= qCount && answered(duel.user2Id) >= qCount;
        if (bothDone) {
          await this.prisma.duel.update({
            where: { id: duelId },
            data: { status: "finished", finishedAt: new Date() },
          });
        }
      } else {
        await this.prisma.duel.update({
          where: { id: duelId },
          data: { status: "finished", finishedAt: new Date() },
        });
      }
    }
    return this.buildResult(duel.id);
  }

  /**
   * [P20] Foydalanuvchining tugallangan duellari tarixi + win-rate. Retention
   * yuzasi — ilgari har duel "unutilardi" (faqat orqaga tugmasi).
   */
  async myDuels(userId: string, limit = 30) {
    const duels = await this.prisma.duel.findMany({
      where: { status: "finished", OR: [{ user1Id: userId }, { user2Id: userId }] },
      orderBy: { finishedAt: "desc" },
      take: Math.min(limit, 50),
      include: { user1: true, user2: true },
    });
    let wins = 0;
    let losses = 0;
    let draws = 0;
    const items = duels.map((d) => {
      const isUser1 = d.user1Id === userId;
      const myScore = isUser1 ? d.score1 : d.score2;
      const foeScore = isUser1 ? d.score2 : d.score1;
      const outcome = myScore > foeScore ? "win" : foeScore > myScore ? "loss" : "draw";
      if (outcome === "win") wins++;
      else if (outcome === "loss") losses++;
      else draws++;
      const foeName =
        d.user2Id === null ? "🤖 Bot" : isUser1 ? (d.user2?.fullName ?? "—") : d.user1.fullName;
      return {
        duelId: d.id,
        vsBot: d.user2Id === null,
        opponentName: foeName,
        myScore,
        foeScore,
        outcome,
        finishedAt: d.finishedAt,
      };
    });
    const total = wins + losses + draws;
    return {
      items,
      stats: {
        total,
        wins,
        losses,
        draws,
        winRate: total > 0 ? Math.round((wins / total) * 100) : 0,
      },
    };
  }

  /** Duel natijasi (g'olib, ballar). */
  async result(userId: string, duelId: string) {
    const duel = await this.prisma.duel.findUnique({ where: { id: duelId } });
    if (!duel) throw new NotFoundException("Duel topilmadi");
    if (duel.user1Id !== userId && duel.user2Id !== userId) throw new ForbiddenException();
    return this.buildResult(duel.id);
  }

  private async buildResult(duelId: string) {
    const duel = await this.prisma.duel.findUnique({
      where: { id: duelId },
      include: { user1: true, user2: true },
    });
    if (!duel) throw new NotFoundException("Duel topilmadi");
    const winner = duelWinner(duel.score1, duel.score2);
    return {
      duelId: duel.id,
      status: duel.status,
      vsBot: duel.user2Id === null,
      score1: duel.score1,
      score2: duel.score2,
      user1: { id: duel.user1Id, fullName: duel.user1.fullName },
      user2: duel.user2
        ? { id: duel.user2.id, fullName: duel.user2.fullName }
        : { id: null, fullName: "🤖 Bot" },
      winner, // "user1" | "user2" | "draw"
    };
  }

  private async pickQuestionIds(liveTestId?: string): Promise<string[]> {
    if (liveTestId) {
      const lt = await this.prisma.liveTest.findFirst({
        where: { id: liveTestId, isDeleted: false },
      });
      const ids = parseIds(lt?.questionIds);
      if (ids.length > 0) return ids.slice(0, DUEL_QUESTION_COUNT);
    }
    // Fallback: mavjud faol savollardan tanlash.
    const qs = await this.prisma.question.findMany({
      where: { isDeleted: false, isActive: true },
      select: { id: true },
      take: DUEL_QUESTION_COUNT,
      orderBy: { createdAt: "desc" },
    });
    return qs.map((q) => q.id);
  }

  private async loadQuestions(questionIds: string[], lang: string) {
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
    const byId = new Map(rows.map((q) => [q.id, q]));
    return questionIds
      .map((qid) => byId.get(qid))
      .filter((q): q is NonNullable<typeof q> => Boolean(q))
      .map((q) => ({
        id: q.id,
        content: tr(q.translations, lang)?.content ?? "",
        points: q.points,
        type: q.type, // multi_select bo'lsa client bir nechta variant tanlatadi
        options: q.options.map((o) => ({
          id: o.id,
          text: tr(o.translations, lang)?.text ?? "",
          order: o.order,
        })),
      }));
  }
}
