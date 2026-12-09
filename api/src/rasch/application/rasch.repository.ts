/** Port of the rasch feature (attempt scoring reads). The Prisma adapter is bound in rasch.module.ts. */
export const RASCH_REPOSITORY = Symbol("RASCH_REPOSITORY");

export interface RaschAttemptRow {
  id: string;
  userId: string;
  status: string;
  kind: string;
  answers: { questionId: string; isCorrect: boolean }[];
}

export interface RaschRepository {
  /** Attempt with its answers (id, userId, status, kind; questionId and isCorrect per answer). */
  findAttemptForScoring(attemptId: string): Promise<RaschAttemptRow | null>;
  /**
   * Answers per question in completed attempts outside the excluded kinds: all answers (totals) and correct answers (corrects).
   */
  countByQuestion(input: { questionIds: string[]; excludedKinds: string[] }): Promise<{
    totals: { questionId: string; count: number }[];
    corrects: { questionId: string; count: number }[];
  }>;
}
