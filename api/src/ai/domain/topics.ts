/**
 * [workstream U] Private-chat topics by subject (decision 9, Bot API 9.3): 5 permanent topics per user
 * (Matematika, Fizika, Kimyo, Biologiya, Boshqa), created lazily with `createForumTopic` and reused.
 *
 * Fail-soft everywhere: when topics are unavailable (bot-level `User.has_topics_enabled=false` from getMe, or Telegram
 * rejects createForumTopic) delivery silently falls back to the plain chat. Duplicates are impossible: an in-process
 * single-flight per (user, subject) + the unique index (user_id, subject) with create-then-recover.
 */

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
const RX: [Subject, RegExp][] = [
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
