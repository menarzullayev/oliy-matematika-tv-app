import type { Cleaned } from "../domain/problem";

/** Injection token of the library repository port. The Prisma adapter is bound in library.module.ts. */
export const LIBRARY_REPOSITORY = Symbol("LIBRARY_REPOSITORY");

export interface SuggestedRow {
  id: string;
  status: string;
}
/** "limit" = daily limit reached, "dup" = same statement exists, otherwise the created row. */
export type SuggestOutcome = "limit" | "dup" | SuggestedRow;

export interface ApprovedSearch {
  topic?: string;
  needle: string;
  page: number;
}

export interface LibraryProblemView {
  id: string;
  topic: string;
  statement: string;
  steps: string[];
  finalAnswer: string;
  createdAt: Date;
}

export interface LibraryRepository {
  /** One atomic step: daily count, then duplicate check, then create. Callers never split these. */
  suggestIfAllowed(input: {
    problem: Cleaned;
    dedupeKey: string;
    userId: string;
    since: Date;
    limit: number;
  }): Promise<SuggestOutcome>;
  searchApproved(search: ApprovedSearch): Promise<LibraryProblemView[]>;
  listByStatus(status?: string): Promise<readonly object[]>;
  /** Changes only a pending row: "ok" when changed, "missing" when no row, "reviewed" when already decided. */
  markReviewed(
    id: string,
    to: "approved" | "rejected",
    adminId: string,
  ): Promise<"ok" | "missing" | "reviewed">;
}
