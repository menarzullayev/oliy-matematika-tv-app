import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { PRACTICE_KINDS } from "../common/kinds";
import { calibrateItems, scoreAttempt, type RaschResult } from "./rasch";

/** Kalibrlash uchun savolga kamida shuncha javob kerak (env bilan sozlanadi). */
const MIN_N = Math.max(5, Number(process.env.RASCH_MIN_N ?? 20) || 20);
/** Urinishdagi savollarning kamida shu ulushi kalibrlangan bo'lsa natija "ishonchli". */
const MIN_COVERAGE = 0.6;

export interface RaschAttemptResult extends RaschResult {
  attemptId: string;
  /** false → kalibrlash ma'lumoti kam; ball ko'rsatma sifatida, rasmiy natija sifatida emas */
  reliable: boolean;
  calibratedItems: number;
  totalItems: number;
  /** ma'lumot kam bo'lsa — oddiy foiz zaxira sifatida */
  fallbackPercentage: number;
}

@Injectable()
export class RaschService {
  constructor(private readonly prisma: PrismaService) {}

  async forAttempt(userId: string, attemptId: string): Promise<RaschAttemptResult> {
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        userId: true,
        status: true,
        kind: true,
        answers: { select: { questionId: true, isCorrect: true } },
      },
    });
    // egalik: boshqa foydalanuvchining urinishi — 403 (mavjudligi ham oshkor qilinmaydi)
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    if (attempt.status !== "completed") throw new BadRequestException("Urinish hali yakunlanmagan");

    const qids = attempt.answers.map((a) => a.questionId);
    const stats: Record<string, { correct: number; total: number }> = {};
    if (qids.length > 0) {
      const base = {
        questionId: { in: qids },
        attempt: { status: "completed", kind: { notIn: [...PRACTICE_KINDS] } },
      };
      const [totals, corrects] = await Promise.all([
        this.prisma.answerLog.groupBy({ by: ["questionId"], where: base, _count: { _all: true } }),
        this.prisma.answerLog.groupBy({
          by: ["questionId"],
          where: { ...base, isCorrect: true },
          _count: { _all: true },
        }),
      ]);
      const cmap = new Map(corrects.map((c) => [c.questionId, c._count._all]));
      for (const t of totals)
        stats[t.questionId] = { correct: cmap.get(t.questionId) ?? 0, total: t._count._all };
    }

    const items = calibrateItems(stats, MIN_N);
    const responses = attempt.answers.map((a) => ({ itemId: a.questionId, correct: a.isCorrect }));
    const result = scoreAttempt(items, responses);
    const total = attempt.answers.length;
    const correct = attempt.answers.filter((a) => a.isCorrect).length;
    const coverage = total > 0 ? items.filter((i) => qids.includes(i.id)).length / total : 0;
    return {
      ...result,
      attemptId: attempt.id,
      reliable: coverage >= MIN_COVERAGE,
      calibratedItems: items.filter((i) => qids.includes(i.id)).length,
      totalItems: total,
      fallbackPercentage: total > 0 ? Math.round((correct / total) * 100) : 0,
    };
  }
}
