/** Fields written when a guest asks: the caller's profile plus the language. */
export interface GuestUserCreate {
  telegramId: string;
  language: string;
  fullName: string;
  lastName?: string | null;
  username?: string | null;
  tgLanguage?: string | null;
  allowsWritePm?: boolean;
  photoUrl?: string | null;
}

export interface GuestUser {
  id: string;
  replyLang: string | null;
  tgLanguage: string | null;
  isBlocked: boolean;
}

/** Persistence of the guest query flow. Prisma adapter: infrastructure/guest-store.ts. */
export interface GuestStore {
  /** Creates or keeps the caller's user row (the caller's profile is written only on create). */
  upsertUser(create: GuestUserCreate): Promise<GuestUser>;
  userByTelegram(telegramId: string): Promise<GuestUser | null>;
  /** The job's status, or null when it does not exist. */
  jobStatus(jobId: string): Promise<{ status: string } | null>;
  /** The Telegram id of the job's owner, or null. */
  ownerTelegramOf(jobId: string): Promise<string | null>;
  /** One of the user's jobs, or null. */
  ownedJob(
    jobId: string,
    userId: string,
  ): Promise<{ id: string; status: string; meta: string | null; createdAt: Date } | null>;
}
