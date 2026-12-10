/** Fields written when a user first talks to the bot (the Telegram profile plus the language). */
export interface SolveUserCreate {
  telegramId: string;
  language: string;
  fullName: string;
  lastName?: string | null;
  username?: string | null;
  tgLanguage?: string | null;
  allowsWritePm?: boolean;
  photoUrl?: string | null;
}

/** The user fields the request path reads. */
export interface SolveUser {
  id: string;
  telegramId: string;
  role: string | null;
  isBlocked: boolean;
  replyLang: string | null;
  tgLanguage: string | null;
}

/** Persistence of the request path's user row and queue count. Prisma adapter: infrastructure/solve-user-store.ts. */
export interface SolveUserStore {
  /** Creates the user on first contact; an existing row is kept as it is. */
  upsertUser(create: SolveUserCreate): Promise<SolveUser>;
  /** Stores the reply language; returns how many rows changed. */
  setReplyLang(telegramId: string, code: string): Promise<number>;
  /** Queued and running jobs, excluding one (the job just accepted). */
  activeAheadCount(excludeJobId: string): Promise<number>;
  /** The oldest queued jobs first, Pro first (the worker's claim candidates). */
  queuedCandidates(
    take: number,
  ): Promise<{ id: string; userId: string; meta: string | null; createdAt: Date }[]>;
  /** Moves one queued job to running; returns how many rows changed (1 = this caller won). */
  claimQueued(jobId: string): Promise<number>;
}
