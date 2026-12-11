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
}
