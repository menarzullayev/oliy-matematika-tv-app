/**
 * [workstream U] Private-chat topics by subject (decision 9, Bot API 9.3): 5 permanent topics per user
 * (Matematika, Fizika, Kimyo, Biologiya, Boshqa), created lazily with `createForumTopic` and reused.
 *
 * Fail-soft everywhere: when topics are unavailable (bot-level `User.has_topics_enabled=false` from getMe, or Telegram
 * rejects createForumTopic) delivery silently falls back to the plain chat. Duplicates are impossible: an in-process
 * single-flight per (user, subject) + the unique index (user_id, subject) with create-then-recover.
 */
import type { PrismaService } from "../../prisma/prisma.service";
import { logger } from "../../common/logger";
import { TOPIC_TITLES, type Subject, type TgFn, type TgResult } from "../domain/topics";

const BOT_INFO_TTL_MS = 10 * 60_000;
const UNAVAILABLE_TTL_MS = 60 * 60_000;
const SOFT_UNAVAILABLE_TTL_MS = 5 * 60_000;

export class TopicService {
  private inflight = new Map<string, Promise<number | null>>();
  private unavailable = new Map<string, number>(); // chatId -> until (ms)
  private botInfo: { enabled: boolean | undefined; at: number } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tg: TgFn,
    private readonly o: { enabled?: () => boolean; now?: () => number } = {},
  ) {}

  private now = () => (this.o.now ?? Date.now)();
  private enabled = () => (this.o.enabled ? this.o.enabled() : process.env.AI_TOPICS !== "0");

  /** Bot-level `User.has_topics_enabled` from getMe: false => skip; true/unknown => try. */
  private async botTopicsOn(): Promise<boolean> {
    const t = this.now();
    if (!this.botInfo || t - this.botInfo.at > BOT_INFO_TTL_MS) {
      let v: boolean | undefined;
      try {
        const r = await this.tg("getMe", {});
        const f = (r.result as { has_topics_enabled?: unknown } | undefined)?.has_topics_enabled;
        v = r.ok && typeof f === "boolean" ? f : undefined;
      } catch {
        v = undefined;
      }
      this.botInfo = { enabled: v, at: t };
    }
    return this.botInfo.enabled !== false;
  }

  /** thread id of the user's topic for this subject, creating it on first use. null => deliver to the plain chat. */
  async threadFor(userId: string, chatId: number, subject: Subject): Promise<number | null> {
    if (!this.enabled()) return null;
    try {
      const row = await this.prisma.userTopic.findUnique({
        where: { userId_subject: { userId, subject } },
      });
      if (row) return row.threadId;
      if ((this.unavailable.get(String(chatId)) ?? 0) > this.now()) return null;
      if (!(await this.botTopicsOn())) return null;
      const key = `${userId}:${subject}`;
      let p = this.inflight.get(key);
      if (!p) {
        p = this.create(userId, chatId, subject).finally(() => this.inflight.delete(key));
        this.inflight.set(key, p);
      }
      return await p;
    } catch (e) {
      logger.warn("ai_topic_failed", { message: String((e as Error)?.message ?? e).slice(0, 120) });
      return null;
    }
  }

  private async create(userId: string, chatId: number, subject: Subject): Promise<number | null> {
    const again = await this.prisma.userTopic.findUnique({
      where: { userId_subject: { userId, subject } },
    });
    if (again) return again.threadId;
    const r = await this.tg("createForumTopic", { chat_id: chatId, name: TOPIC_TITLES[subject] });
    const threadId = (r.result as { message_thread_id?: unknown } | undefined)?.message_thread_id;
    if (!r.ok || typeof threadId !== "number") {
      const d = String(r.description ?? "");
      this.unavailable.set(
        String(chatId),
        this.now() +
          (/topic|forum|not enabled|method/i.test(d)
            ? UNAVAILABLE_TTL_MS
            : SOFT_UNAVAILABLE_TTL_MS),
      );
      logger.info("ai_topic_unavailable", { description: d.slice(0, 120) });
      return null;
    }
    try {
      await this.prisma.userTopic.create({ data: { userId, subject, threadId } });
      return threadId;
    } catch (e) {
      // another process created the row first (unique index): use theirs and remove our duplicate topic
      const existing = await this.prisma.userTopic
        .findUnique({ where: { userId_subject: { userId, subject } } })
        .catch(() => null);
      if (existing) {
        await this.tg("deleteForumTopic", { chat_id: chatId, message_thread_id: threadId }).catch(
          () => {},
        );
        return existing.threadId;
      }
      logger.warn("ai_topic_store_failed", {
        message: String((e as Error)?.message ?? e).slice(0, 120),
      });
      return threadId;
    }
  }

  /** The topic was deleted by the user: forget it so the next result creates it again. */
  async forget(userId: string, subject: Subject, threadId?: number): Promise<void> {
    await this.prisma.userTopic
      .deleteMany({ where: { userId, subject, ...(threadId ? { threadId } : {}) } })
      .catch(() => {});
  }
}
