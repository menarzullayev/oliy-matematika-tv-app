/**
 * [workstream U] Private-chat topics by subject (decision 9, Bot API 9.3): 5 permanent topics per user
 * (Matematika, Fizika, Kimyo, Biologiya, Boshqa), created lazily with `createForumTopic` and reused.
 *
 * Fail-soft everywhere: when topics are unavailable (bot-level `User.has_topics_enabled=false` from getMe, or Telegram
 * rejects createForumTopic) delivery silently falls back to the plain chat. Duplicates are impossible: an in-process
 * single-flight per (user, subject) + the unique index (user_id, subject) with create-then-recover.
 */
import type { PrismaService } from "../prisma/prisma.service";
import { logger } from "../common/logger";

export type Subject = "math" | "physics" | "chemistry" | "biology" | "other";
export const SUBJECTS: readonly Subject[] = ["math", "physics", "chemistry", "biology", "other"];
export const TOPIC_TITLES: Record<Subject, string> = {
  math: "Matematika",
  physics: "Fizika",
  chemistry: "Kimyo",
  biology: "Biologiya",
  other: "Boshqa",
};

const NAME_ALIASES: Record<string, Subject> = {
  matematika: "math",
  математика: "math",
  algebra: "math",
  geometriya: "math",
  fizika: "physics",
  физика: "physics",
  kimyo: "chemistry",
  химия: "chemistry",
  biologiya: "biology",
  биология: "biology",
  informatika: "other",
  informatics: "other",
  other: "other",
  boshqa: "other",
};

/** Router / scan subject (`math|physics|chemistry|biology|informatics|other|none`, or a Uzbek/Russian name) -> Subject; undefined = no evidence. */
export function normalizeSubject(raw: unknown): Subject | undefined {
  if (typeof raw !== "string") return undefined;
  const v = raw.trim().toLowerCase();
  if ((SUBJECTS as readonly string[]).includes(v)) return v as Subject;
  return Object.hasOwn(NAME_ALIASES, v) ? NAME_ALIASES[v] : undefined; // "none", garbage => undefined
}

const nrm = (t: string) =>
  t
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ʻʼ’‘`´]/g, "'");
const RX: Array<[Subject, RegExp]> = [
  [
    "chemistry",
    /kimyo|reaksiya|kislota|molyar|\bmol\b|oksid|elektroliz|ion tenglama|valent|davriy jadval|химия|реакци|кислот|молярн|оксид|электролиз|валентн|\bph\b|н2о|h2o|nacl|h2so4/u,
  ],
  [
    "physics",
    /fizika|tezlanish|tezlik|kuchlanish|qarshilik|tok kuchi|\bom\b|joul|vatt|nyuton|impuls|energiya|zaryad|magnit|optika|linza|tebranish|физик|ускорени|скорость|напряжени|сопротивлени|ньютон|импульс|энерги|заряд|магнит|линза|колебани/u,
  ],
  [
    "biology",
    /biologiya|hujayra|fotosintez|genetika|dnk|xromosoma|organizm|evolyutsiya|ekosistema|ferment|oqsil|bakteriya|virus|биологи|клетк|фотосинтез|генетик|днк|хромосом|эволюци|экосистем|фермент|белок|бактери/u,
  ],
  [
    "math",
    /matematika|tenglama|tengsizlik|funksiya|hosila|integral|logarifm|ildiz|kvadrat|uchburchak|aylana|progressiya|matritsa|vektor|kasr|foiz|математик|уравнени|неравенств|функци|производн|интеграл|логарифм|треугольник|окружност|прогресс|матриц|вектор|дроб|процент/u,
  ],
];

/** Keyword evidence only (uz / ru): the subject of a text, or undefined when nothing matches. First strong hit wins (specific sciences before math). */
export function detectSubject(text: string): Subject | undefined {
  const t = nrm(String(text ?? ""));
  if (!t) return undefined;
  for (const [s, re] of RX) if (re.test(t)) return s;
  return undefined;
}

/** Subject of a job: router/scan value first, then keyword evidence, then the intent default (solve -> math, else other). */
export function pickSubject(o: {
  routerSubject?: unknown;
  scanSubject?: unknown;
  text?: string;
  intent?: string;
}): Subject {
  return (
    normalizeSubject(o.routerSubject) ??
    normalizeSubject(o.scanSubject) ??
    detectSubject(o.text ?? "") ??
    (o.intent === "solve" || o.intent === undefined ? "math" : "other")
  );
}

// ───────────── thread plumbing (pure) ─────────────

/**
 * Methods that get the topic thread: RESULTS only. sendMessageDraft (progress + its stop button) deliberately stays in
 * the chat where the user just wrote, so the user sees it; the final message then lands in the subject topic.
 */
export const THREAD_METHODS: ReadonlySet<string> = new Set([
  "sendMessage",
  "sendRichMessage",
  "sendDocument",
  "sendPoll",
]);

/** Body for the call with the topic applied. A reply to a message outside the topic is dropped (it would point across threads). */
export function withThread<B extends Record<string, unknown>>(
  method: string,
  body: B,
  threadId: number | undefined,
): B {
  if (!threadId || !THREAD_METHODS.has(method)) return body;
  const { reply_parameters: _drop, ...rest } = body as Record<string, unknown>;
  return { ...rest, message_thread_id: threadId } as unknown as B;
}

/** Telegram says the topic no longer exists (user deleted it): forget the row and fall back / recreate. */
export const isThreadGone = (description: unknown): boolean =>
  /thread not found|topic.{0,20}(not found|deleted|closed|invalid)|TOPIC_ID_INVALID|TOPIC_DELETED|message thread/i.test(
    String(description ?? ""),
  );

// ───────────── the store ─────────────

export interface TgResult {
  ok: boolean;
  description?: string;
  result?: { message_id?: number; message_thread_id?: number; [k: string]: unknown };
}
export type TgFn = (method: string, body: Record<string, unknown>) => Promise<TgResult>;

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
