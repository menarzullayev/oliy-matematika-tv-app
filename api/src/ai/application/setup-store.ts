/** Persistence of the AI setup: the singleton config, the reply-language preference and the active-job count. Prisma adapter: infrastructure/setup-store.ts. */
export interface SetupStore {
  /** Upserts the singleton AI config and returns its provider. */
  upsertConfig(
    create: { provider?: string },
    update: { provider?: string },
  ): Promise<{ provider: string }>;
  setReplyLang(userId: string, replyLang: string): Promise<void>;
  /** Queued and running jobs of the user. */
  activeJobCount(userId: string): Promise<number>;
  /** Records a non-task message as a failed router row (outside the daily quota; its model cost still counts). */
  recordFailedRouterJob(input: {
    userId: string;
    error: string;
    costUsd: number;
    finishedAt: Date;
    meta: string;
  }): Promise<void>;
}

/** The reply-language preference of a Telegram user (onboarding reads it without writing). */
export interface UserPrefsStore {
  replyPrefs(
    telegramId: string,
  ): Promise<{ replyLang: string | null; tgLanguage: string | null } | null>;
}
