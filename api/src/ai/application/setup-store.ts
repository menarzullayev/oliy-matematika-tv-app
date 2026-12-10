/** Persistence of the AI setup: the singleton config, the reply-language preference and the active-job count. Prisma adapter: infrastructure/setup-store.ts. */
export interface SetupStore {
  /** Upserts the singleton AI config and returns its provider. */
  upsertConfig(
    create: { provider?: string },
    update: { provider?: string },
  ): Promise<{ provider: string }>;
  /** The reply-language preference of a Telegram user, or null when the user is unknown. */
  replyPrefs(
    telegramId: string,
  ): Promise<{ replyLang: string | null; tgLanguage: string | null } | null>;
  setReplyLang(userId: string, replyLang: string): Promise<void>;
  /** Queued and running jobs of the user. */
  activeJobCount(userId: string): Promise<number>;
}
