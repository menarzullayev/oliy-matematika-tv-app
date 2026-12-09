import { BadRequestException, ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { PRACTICE_KINDS } from "../../common/kinds";
import { calibrateItems, scoreAttempt, type RaschResult } from "../domain/rasch";
import { RASCH_REPOSITORY, type RaschRepository } from "./rasch.repository";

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
  constructor(@Inject(RASCH_REPOSITORY) private readonly repo: RaschRepository) {}

  async forAttempt(userId: string, attemptId: string): Promise<RaschAttemptResult> {
    const attempt = await this.repo.findAttemptForScoring(attemptId);
    // egalik: boshqa foydalanuvchining urinishi — 403 (mavjudligi ham oshkor qilinmaydi)
    if (!attempt || attempt.userId !== userId) throw new ForbiddenException();
    if (attempt.status !== "completed") throw new BadRequestException("Urinish hali yakunlanmagan");

    const qids = attempt.answers.map((a) => a.questionId);
    const stats: Record<string, { correct: number; total: number }> = {};
    if (qids.length > 0) {
      const { totals, corrects } = await this.repo.countByQuestion({
        questionIds: qids,
        excludedKinds: [...PRACTICE_KINDS],
      });
      const cmap = new Map(corrects.map((c) => [c.questionId, c.count]));
      for (const t of totals)
        stats[t.questionId] = { correct: cmap.get(t.questionId) ?? 0, total: t.count };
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
