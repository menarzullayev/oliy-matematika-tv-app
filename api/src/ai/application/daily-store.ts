/** One daily post row, as the daily state machine reads it (the same fields as the stored row). */
export interface DailyRow {
  id: string;
  date: string;
  subject: string;
  topic: string;
  statement: string;
  postText: string;
  solution: string;
  channelMessageId: number | null;
  revealMessageId: number | null;
  status: string;
  attempts: number;
  costUsd: number;
  error: string | null;
  postedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Changes to the state of one daily post row (only the fields the claim and release write). */
export interface DailyRowUpdate {
  status?: string;
  attempts?: { increment: number } | { decrement: number };
  error?: string | null;
  costUsd?: { increment: number };
  subject?: string;
  topic?: string;
  statement?: string;
  postText?: string;
  solution?: string;
  channelMessageId?: number | null;
  revealMessageId?: number | null;
  postedAt?: Date | null;
}

/** Persistence of the daily post claim and release. Prisma adapter: infrastructure/daily-store.ts. */
export interface DailyStore {
  /** The row for this date, or null. */
  dailyByDate(date: string): Promise<{ id: string } | null>;
  /** The full row for this date, or null. */
  rowByDate(date: string): Promise<DailyRow | null>;
  /** Claims a failed row for a retry; returns how many rows changed. */
  claimFailed(date: string): Promise<number>;
  /** Creates the claim row for a new date (throws when the unique date is taken). */
  createClaim(date: string): Promise<{ id: string }>;
  updateRow(id: string, data: DailyRowUpdate): Promise<void>;
  deleteRow(id: string): Promise<void>;
  /** The system user that owns the daily post, created on first use. */
  upsertSystemUser(create: DailySystemUserCreate): Promise<{ id: string }>;
  /** Statements of the posts before `date`, newest first, that have one. */
  previousStatements(date: string, take: number): Promise<{ statement: string }[]>;
  /** Updates the row only while it is still ready; returns how many rows changed. */
  updateIfReady(id: string, data: DailyRowUpdate): Promise<number>;
  /** Updates the row only while its status is `fromStatus`; returns how many rows changed. */
  updateIfStatus(id: string, fromStatus: string, data: DailyRowUpdate): Promise<number>;
}

export interface DailySystemUserCreate {
  telegramId: string;
  fullName: string;
  isBlocked: boolean;
  notifyOptOut: boolean;
  language: string;
}
