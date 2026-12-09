/**
 * Solver daily quota and attempt log (Y1-1 money, 0008.123). The count and the reservation are one atomic step in
 * the adapter, so parallel requests cannot pass the limit together.
 */
export const SOLVE_QUOTA = Symbol("SOLVE_QUOTA");

export interface ActiveSubscription {
  tier: string;
  startedAt: Date;
  expiresAt: Date | null;
}

export interface SolveQuotaPort {
  activeSubscriptions(userId: string): Promise<ActiveSubscription[]>;
  /** Counts attempts since `since`; below `limit`, inserts a pending attempt and returns it. null = limit reached. */
  reserve(userId: string, since: Date, limit: number): Promise<{ id: string } | null>;
  complete(id: string, status: string, verified: boolean): Promise<void>;
  fail(id: string): Promise<void>;
}
