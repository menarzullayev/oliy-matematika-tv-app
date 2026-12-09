import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { RaschAttemptRow, RaschRepository } from "../application/rasch.repository";

/** Prisma adapter of the rasch port. Same queries as before; groupBy results are returned as counts. */
@Injectable()
export class PrismaRaschRepository implements RaschRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAttemptForScoring(attemptId: string): Promise<RaschAttemptRow | null> {
    return this.prisma.attempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        userId: true,
        status: true,
        kind: true,
        answers: { select: { questionId: true, isCorrect: true } },
      },
    });
  }

  async countByQuestion(input: { questionIds: string[]; excludedKinds: string[] }) {
    const base = {
      questionId: { in: input.questionIds },
      attempt: { status: "completed", kind: { notIn: input.excludedKinds } },
    };
    const [totals, corrects] = await Promise.all([
      this.prisma.answerLog.groupBy({ by: ["questionId"], where: base, _count: { _all: true } }),
      this.prisma.answerLog.groupBy({
        by: ["questionId"],
        where: { ...base, isCorrect: true },
        _count: { _all: true },
      }),
    ]);
    return {
      totals: totals.map((t) => ({ questionId: t.questionId, count: t._count._all })),
      corrects: corrects.map((c) => ({ questionId: c.questionId, count: c._count._all })),
    };
  }
}
