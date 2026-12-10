import type { ChatKind } from "../domain/replies";

/**
 * Intent router (stage 2). Six intents; the model-based classifier (Haiku, python entry owned by
 * another workstream) is pluggable via `ClassifyFn`. A deterministic heuristic is the fallback when
 * no classifier is set, it fails, times out, or returns garbage.
 */
export type Intent = "solve" | "explain" | "create" | "chat" | "unclear" | "off_topic";
export const INTENTS: readonly Intent[] = [
  "solve",
  "explain",
  "create",
  "chat",
  "unclear",
  "off_topic",
];
export const TASK_INTENTS: ReadonlySet<Intent> = new Set<Intent>(["solve", "explain", "create"]);

export const isIntent = (v: unknown): v is Intent =>
  typeof v === "string" && (INTENTS as readonly string[]).includes(v);
export const isTaskIntent = (i: Intent): boolean => TASK_INTENTS.has(i);

export interface ClassifyInput {
  text: string;
  hasImage: boolean;
}
export interface ClassifyResult {
  intent: Intent;
  confidence?: number;
  costUsd?: number;
  model?: string;
}
/** Return null/undefined to say "no opinion" (the heuristic then decides). */
export type ClassifyFn = (input: ClassifyInput) => Promise<ClassifyResult | null | undefined>;

export interface RouteResult {
  intent: Intent;
  source: "model" | "heuristic";
  costUsd: number;
  chatKind: ChatKind;
  confidence?: number;
}

const ALIASES: Record<string, Intent> = {
  greeting: "chat",
  smalltalk: "chat",
  "off-topic": "off_topic",
  offtopic: "off_topic",
  "off topic": "off_topic",
};

/** Validate untrusted classifier output (it may come from a model). */
export function validateClassifyResult(raw: unknown): ClassifyResult | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.intent === "string" ? r.intent.trim().toLowerCase() : "";
  const intent = isIntent(name) ? name : Object.hasOwn(ALIASES, name) ? ALIASES[name] : undefined;
  if (!intent) return null;
  const confidence =
    typeof r.confidence === "number" &&
    Number.isFinite(r.confidence) &&
    r.confidence >= 0 &&
    r.confidence <= 1
      ? r.confidence
      : undefined;
  const costUsd =
    typeof r.costUsd === "number" && Number.isFinite(r.costUsd) && r.costUsd >= 0
      ? Math.min(r.costUsd, 1)
      : 0;
  return {
    intent,
    confidence,
    costUsd,
    model: typeof r.model === "string" ? r.model.slice(0, 40) : undefined,
  };
}

// ───────────── heuristic ─────────────

const norm = (t: string): string =>
  t
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ʻʼ’‘`´]/g, "'")
    .trim();
/** Unicode-aware whole-word match for short tokens. */
const word = (w: string): RegExp => new RegExp(`(^|[^\\p{L}])(?:${w})([^\\p{L}]|$)`, "u");

const GREETING = word(
  "salom|assalomu|assalom|hayrli|hello|hi|hey|привет|здравствуй\\p{L}*|добрый|салом|ассалому|ҳайрли|хайрли|qalaysan|qalaysiz|yaxshimisan|yaxshimisiz|как дела|nima gap",
);
const THANKS = word(
  "rahmat|raxmat|katta rahmat|спасибо|благодарю|рахмат|раҳмат|thanks|thank you|tashakkur|ташаккур",
);
const ABOUT =
  /nima qila olasan|nima qila olasiz|kimsan|kimsiz|ким сан|нима қила оласан|ты кто|кто ты|что ты умеешь|что умеешь|what can you do|yordam|помощь|ёрдам/u;

const CREATE =
  /tuz(ib)?\s*ber|\btuz\b|o'xshash|yangi (masala|misol|test)|mashq|yarat|придумай|составь|создай|сгенерируй|похожую|ўхшаш|тузиб бер|яратинг|генерир|generate/u;
const EXPLAIN =
  /tushuntir|izohla|nima degani|nima u\b|nega\b|nima uchun|qanday ishlaydi|тушунтир|нима дегани|объясн|что такое|как работает|почему|в чем смысл|explain/u;
const SOLVE_KW =
  /yech|hisobla|topin|toping|isbotla|soddalashtir|ечинг|ечиб|ҳисобла|хисобла|топинг|исботла|реши|найди|вычисли|докажи|упрости|solve/u;
const TASK_NOUN = /masala|misol|mashq|test|savol|задач|пример|тест|вопрос|масала|мисол|машқ|савол/u;
const MATH_VOCAB = new RegExp(
  [
    "tenglama",
    "tengsizlik",
    "funksiya",
    "hosila",
    "integral",
    "logarifm",
    "ildiz",
    "daraja",
    "kvadrat",
    "uchburchak",
    "to'rtburchak",
    "doira",
    "aylana",
    "burchak",
    "perimetr",
    "hajm",
    "ehtimol",
    "progressiya",
    "matritsa",
    "vektor",
    "determinant",
    "kasr",
    "foiz",
    "ko'phad",
    "уравнени",
    "неравенств",
    "функци",
    "производн",
    "интеграл",
    "логарифм",
    "корен",
    "степен",
    "треугольник",
    "окружност",
    "площад",
    "периметр",
    "объем",
    "объём",
    "вероятност",
    "прогресс",
    "матриц",
    "вектор",
    "дроб",
    "процент",
    "многочлен",
    "тенглама",
    "тенгсизлик",
    "ҳосила",
    "илдиз",
    "даража",
    "учбурчак",
    "доира",
    "айлана",
    "бурчак",
    "ҳажм",
    "эҳтимол",
    "каср",
    "фоиз",
  ].join("|"),
  "u",
);
/** A study document request (works for any subject): needs no math vocabulary. */
const DOC_NOUN =
  /referat|taqdimot|prezentatsiya|esse|kurs ishi|diplom|реферат|презентац|доклад|курсов|дипломн|тақдимот/u;
const DOC_VERB =
  /yoz|tuz|tayyorla|qil(ib)?\s*ber|yarat|hozirla|напиш|сдела|подготов|созда|сгенер|write|make|prepare|create/u;
const MATH_FN = word("sin|cos|tan|tg|ctg|log|ln|lim|sqrt|exp|limit|лимит|предел");
/** A formula-looking text: operators, powers, roots, comparisons, "3x", "x2". */
const STRONG_MATH =
  /[=^√∫∑π≤≥±×÷]|\d\s*[+\-*/×÷]\s*[\d(a-zа-я]|\d\s*[a-z]\b|\b[a-z]\s*[+\-*/]\s*\d/u;

export interface HeuristicResult {
  intent: Intent;
  chatKind: ChatKind;
  strongMath: boolean;
}

export function chatKindOf(text: string): ChatKind {
  const t = norm(text);
  if (THANKS.test(t)) return "thanks";
  if (ABOUT.test(t)) return "other";
  if (GREETING.test(t)) return "greeting";
  return "other";
}

/** Deterministic fallback classifier. Leans towards "solve" whenever math evidence exists. */
export function heuristicIntent(text: string, hasImage = false): HeuristicResult {
  const t = norm(typeof text === "string" ? text.slice(0, 4000) : "");
  const chatKind = chatKindOf(t);
  const strongMath = STRONG_MATH.test(t) || MATH_FN.test(t);
  if (hasImage) return { intent: "solve", chatKind, strongMath };
  const hasDigit = /\d/.test(t);
  const vocab = MATH_VOCAB.test(t);
  const words = (t.match(/[\p{L}\p{N}']+/gu) ?? []).length;
  const chatty = GREETING.test(t) || THANKS.test(t) || ABOUT.test(t);
  const done = (intent: Intent): HeuristicResult => ({ intent, chatKind, strongMath });

  if (!t || !/[\p{L}\p{N}]/u.test(t)) return done("unclear");
  if (chatty && !strongMath && !hasDigit && !vocab && words <= 8) return done("chat");
  if (DOC_NOUN.test(t) && DOC_VERB.test(t)) return done("create"); // "… referat yozib ber" (any subject)
  if (CREATE.test(t) && (vocab || strongMath || TASK_NOUN.test(t))) return done("create");
  if (EXPLAIN.test(t) && (vocab || strongMath)) return done("explain");
  if (strongMath) return done("solve");
  if (SOLVE_KW.test(t) && (hasDigit || vocab)) return done("solve");
  if (hasDigit && words >= 4) return done("solve");
  if (vocab && words >= 3) return done("solve");
  if (words <= 2 || t.length < 10) return done("unclear");
  if (SOLVE_KW.test(t) || EXPLAIN.test(t) || CREATE.test(t)) return done("unclear"); // refers to context we do not have
  return done("off_topic");
}

// ───────────── routing ─────────────

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new Error("classify_timeout")), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

export interface RouteOptions {
  timeoutMs?: number;
  /** Below this confidence the heuristic decides instead of the model. */
  minConfidence?: number;
  onError?: (e: unknown) => void;
}

export async function routeMessage(
  input: ClassifyInput,
  classify?: ClassifyFn | null,
  opts: RouteOptions = {},
): Promise<RouteResult> {
  const h = heuristicIntent(input.text, input.hasImage);
  const fallback: RouteResult = {
    intent: h.intent,
    source: "heuristic",
    costUsd: 0,
    chatKind: h.chatKind,
  };
  if (!classify || input.hasImage) return fallback;
  let res: ClassifyResult | null = null;
  try {
    res = validateClassifyResult(await withTimeout(classify(input), opts.timeoutMs ?? 25_000));
  } catch (e) {
    opts.onError?.(e);
    return fallback;
  }
  if (!res) return fallback;
  const costUsd = res.costUsd ?? 0;
  if (res.confidence !== undefined && res.confidence < (opts.minConfidence ?? 0.5))
    return { ...fallback, costUsd };
  // A real formula must never be lost to a non-task verdict: fail towards helping.
  if (!isTaskIntent(res.intent) && h.strongMath) return { ...fallback, intent: "solve", costUsd };
  return {
    intent: res.intent,
    source: "model",
    costUsd,
    chatKind: h.chatKind,
    confidence: res.confidence,
  };
}
