/** Changes to the state of one daily post row (only the fields the claim and release write). */
export interface DailyRowUpdate {
  status?: string;
  attempts?: { increment: number } | { decrement: number };
  error?: string | null;
}

/** Persistence of the daily post claim and release. Prisma adapter: infrastructure/daily-store.ts. */
export interface DailyStore {
  /** The row for this date, or null. */
  dailyByDate(date: string): Promise<{ id: string } | null>;
  /** Claims a failed row for a retry; returns how many rows changed. */
  claimFailed(date: string): Promise<number>;
  /** Creates the claim row for a new date (throws when the unique date is taken). */
  createClaim(date: string): Promise<{ id: string }>;
  updateRow(id: string, data: DailyRowUpdate): Promise<void>;
  deleteRow(id: string): Promise<void>;
}
