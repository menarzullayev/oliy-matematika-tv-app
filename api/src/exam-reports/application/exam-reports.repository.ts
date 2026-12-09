/** Port of the exam-reports feature. The Prisma adapter is bound in exam-reports.module.ts. */
export const EXAM_REPORTS_REPOSITORY = Symbol("EXAM_REPORTS_REPOSITORY");

export interface ExamReportRow {
  id: string;
  userId: string;
  examName: string;
  text: string;
  status: string;
  dedupeKey: string;
  reviewedBy: string | null;
  reviewNote: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
}

export type SubmitOutcome =
  { kind: "created"; row: ExamReportRow } | { kind: "limit" } | { kind: "duplicate" };

export interface ExamReportsRepository {
  /**
   * One atomic step: daily count, duplicate check, create, in one transaction in the adapter.
   * Race R1 (count and create are not serialised under READ COMMITTED) is kept; fix in a follow-up PR.
   */
  submitWithDailyLimit(input: {
    userId: string;
    examName: string;
    text: string;
    dedupeKey: string;
    windowStart: Date;
    dailyLimit: number;
  }): Promise<SubmitOutcome>;
  findMine(
    userId: string,
  ): Promise<Pick<ExamReportRow, "id" | "examName" | "status" | "createdAt">[]>;
  /** examName is already cleaned by the service; undefined means no filter. */
  findApprovedPublic(
    examName: string | undefined,
  ): Promise<Pick<ExamReportRow, "id" | "examName" | "text" | "reviewedAt">[]>;
  listForAdmin(status: string | undefined): Promise<ExamReportRow[]>;
  findById(id: string): Promise<ExamReportRow | null>;
  /** Updates only while the status is still fromStatus; true when exactly one row changed. */
  reviewIfStatusUnchanged(input: {
    id: string;
    fromStatus: string;
    toStatus: string;
    reviewedBy: string;
    reviewNote: string | null;
    reviewedAt: Date;
  }): Promise<boolean>;
}
