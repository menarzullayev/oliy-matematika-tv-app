/**
 * Practice ("Mashq") button — pure helpers, no I/O. After a solved task the user can press "🎯 Mashq" and get a few
 * similar questions as native Telegram quiz polls (Bot API 9.6: sendPoll type=quiz, `correct_option_ids`,
 * `allows_multiple_answers`, `explanation`). Source order: the question bank first, AI only fills the gap; every AI
 * question was verified by Opus in the Python worker before it is stored (`practice_questions.verified`).
 *
 * Quota: questions served from the bank are free (no model call, no daily use). Generated questions cost one
 * "explain-type" use per 5 generated questions (`practiceUnits`). Poll answers are never tracked per user.
 */
import { createHash } from "node:crypto";

export const QZ_PREFIX = "qz:";
export const QZ_COUNT = 3; // questions per press (<= QZ_QUESTIONS_PER_UNIT, so one press is at most one use)
export const QZ_QUESTIONS_PER_UNIT = 5; // one explain-type use per 5 GENERATED questions
export const QZ_TTL_MS = 24 * 3_600_000;
export const QZ_RUNNING_STALE_MS = 12 * 60_000;
export const QZ_DAILY_PER_USER = 6;
export const QZ_MAX_CONCURRENT = 1; // generation (model) runs at the same time

// Telegram sendPoll limits
export const POLL_MAX_QUESTION = 300;
export const POLL_MAX_OPTION = 100;
export const POLL_MAX_EXPLANATION = 200;
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 10; // the API allows 12; capped lower on purpose

export const QZ_TEXT = {
  button: "🎯 Mashq",
  started: "🎯 Mashq tayyorlanmoqda…",
  startedBank: "🎯 Mashq savollari yuborilmoqda…",
  intro: (n: number) =>
    `🎯 Mashq: ${n} ta o'xshash savol. Javobni tanlang, to'g'risi darhol ko'rinadi.`,
  done: "Mashq allaqachon yuborilgan.",
  running: "Mashq tayyorlanmoqda, biroz kuting…",
  stale: "Bu tugma eskirgan. Masalani qayta yuboring.",
  missing: "Bu yechim uchun mashq mavjud emas.",
  gone: "Bu tugma sizga tegishli emas yoki eskirgan.",
  daily: "Bugungi mashq limiti tugadi. Ertaga urinib ko'ring.",
  busy: "Hozir band, birozdan keyin qayta bosing.",
  disabled: "Xizmat vaqtincha to'xtatilgan. Keyinroq urinib ko'ring.",
  quota: "Bugungi bepul limit tugadi. Ertaga qayta urinib ko'ring.",
  failed:
    "Kechirasiz, mashq savollari bu safar chiqmadi. Bepul urinishingiz qaytarildi, tugmani qayta bosing.",
};

export const practiceButton = (jobId: string) => ({
  text: QZ_TEXT.button,
  callback_data: `${QZ_PREFIX}${jobId}`,
});

/** Adds the practice button as its own row under an existing keyboard (the existing rows stay untouched). */
export function withPracticeButton(
  markup: { inline_keyboard: unknown[][] } | undefined,
  jobId: string,
): { inline_keyboard: unknown[][] } {
  return { inline_keyboard: [...(markup?.inline_keyboard ?? []), [practiceButton(jobId)]] };
}

/** callback_data -> original job id (strict uuid) or null. */
export function parseQzData(data: string): string | null {
  const m = String(data).match(/^qz:([0-9a-f-]{36})$/);
  return m ? m[1] : null;
}

// ───────────── quota (pure) ─────────────

/** Explain-type uses a practice set costs: bank-served questions are free, generated ones cost 1 use per 5. */
export function practiceUnits(generated: number): number {
  const g = Math.max(0, Math.floor(Number(generated) || 0));
  return Math.ceil(g / QZ_QUESTIONS_PER_UNIT);
}

export interface QzMeta {
  statement?: string;
  solution?: string;
  qzState?: "running" | "done" | "failed";
  qzAt?: number;
  [k: string]: unknown;
}

export interface QzDecisionInput {
  status: string;
  createdAt: number;
  meta: QzMeta;
  now: number;
  userDayCount: number; // this user's practice sets finished in the last 24 h
  userRunning: number; // this user's other (non-stale) running sets
  globalRunning: number; // generation runs in flight
  bankAvailable: number; // verified bank/stored questions that match the topic
  n?: number;
}

export type QzDecision =
  | { act: "start"; fromBank: number; generate: number; units: number }
  | { act: "deny"; toast: string };

/** Decision order: eligibility -> stale -> idempotency -> per-user limit -> source split -> load (only when a model is needed). */
export function decidePractice(i: QzDecisionInput): QzDecision {
  const deny = (toast: string): QzDecision => ({ act: "deny", toast });
  const n = Math.max(1, i.n ?? QZ_COUNT);
  if (i.status !== "done" || !i.meta.statement) return deny(QZ_TEXT.missing);
  if (i.now - i.createdAt > QZ_TTL_MS) return deny(QZ_TEXT.stale);
  if (i.meta.qzState === "done") return deny(QZ_TEXT.done);
  if (i.meta.qzState === "running" && i.now - Number(i.meta.qzAt ?? 0) < QZ_RUNNING_STALE_MS)
    return deny(QZ_TEXT.running);
  if (i.userDayCount >= QZ_DAILY_PER_USER) return deny(QZ_TEXT.daily);
  const fromBank = Math.min(n, Math.max(0, i.bankAvailable));
  const generate = n - fromBank;
  if (generate > 0) {
    if (i.userRunning >= 1) return deny(QZ_TEXT.busy);
    if (i.globalRunning >= QZ_MAX_CONCURRENT) return deny(QZ_TEXT.busy);
  }
  return { act: "start", fromBank, generate, units: practiceUnits(generate) };
}

// ───────────── poll items ─────────────

export interface PollItem {
  stem: string;
  options: string[];
  correctIds: number[];
  explanation: string;
}

/** Bank questions are LaTeX; a poll is plain text. Converts the common constructs, anything left over is rejected by validatePollItem. */
export function latexToPlain(input: string): string {
  let s = String(input ?? "");
  s = s.replace(/\\\(|\\\)|\\\[|\\\]/g, "").replace(/\$\$?/g, "");
  for (let k = 0; k < 4; k++)
    s = s.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_m, a, b) => `${paren(a)}/${paren(b)}`);
  s = s.replace(/\\sqrt\[(\d+)\]\{([^{}]*)\}/g, "$1√($2)").replace(/\\sqrt\{([^{}]*)\}/g, "√($1)");
  const sup: Record<string, string> = {
    "0": "⁰",
    "1": "¹",
    "2": "²",
    "3": "³",
    "4": "⁴",
    "5": "⁵",
    "6": "⁶",
    "7": "⁷",
    "8": "⁸",
    "9": "⁹",
    "-": "⁻",
  };
  s = s.replace(/\^\{?(-?\d)\}?/g, (_m, d: string) =>
    d
      .split("")
      .map((c) => sup[c] ?? c)
      .join(""),
  );
  const map: [RegExp, string][] = [
    [/\\cdot|\\times/g, "·"],
    [/\\div/g, "÷"],
    [/\\leq?\b/g, "≤"],
    [/\\geq?\b/g, "≥"],
    [/\\neq?\b/g, "≠"],
    [/\\pm/g, "±"],
    [/\\pi\b/g, "π"],
    [/\\infty/g, "∞"],
    [/\\approx/g, "≈"],
    [/\\to\b|\\rightarrow/g, "→"],
    [/\\left|\\right/g, ""],
    [/\\text\{([^{}]*)\}|\\mathrm\{([^{}]*)\}/g, "$1$2"],
    [/\\[,;:! ]/g, " "],
    [/\\%/g, "%"],
  ];
  for (const [re, to] of map) s = s.replace(re, to);
  return s
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
const paren = (x: string) => (/^[\w.]+$/.test(x.trim()) ? x.trim() : `(${x.trim()})`);

const norm = (s: string) =>
  s.normalize("NFKC").replace(/−/g, "-").toLowerCase().replace(/\s+/g, " ").trim();

/** Same rules as ai-worker/aisolver/quiz.py check_item (bank rows do not pass through Python). Returns problem codes. */
export function validatePollItem(it: PollItem): string[] {
  const p: string[] = [];
  const bad = /[\\$]|<[a-zA-Z/]/;
  if (!it.stem?.trim()) p.push("stem_empty");
  else if (it.stem.trim().length > POLL_MAX_QUESTION) p.push("stem_too_long");
  else if (bad.test(it.stem)) p.push("stem_markup");
  const o = Array.isArray(it.options) ? it.options : [];
  if (o.length < POLL_MIN_OPTIONS || o.length > POLL_MAX_OPTIONS) p.push("option_count");
  if (o.some((x) => typeof x !== "string" || !x.trim())) p.push("option_empty");
  if (o.some((x) => typeof x === "string" && x.trim().length > POLL_MAX_OPTION))
    p.push("option_too_long");
  if (o.some((x) => typeof x === "string" && bad.test(x))) p.push("option_markup");
  if (new Set(o.map((x) => norm(String(x)))).size !== o.length) p.push("duplicate_options");
  const c = it.correctIds;
  if (
    !Array.isArray(c) ||
    c.length === 0 ||
    !c.every((x) => Number.isInteger(x) && x >= 0 && x < o.length) ||
    new Set(c).size !== c.length
  )
    p.push("correct_invalid");
  else if (c.length >= o.length) p.push("all_correct");
  return p;
}

/** Telegram allows at most 200 characters and 2 line feeds in a quiz explanation. */
export function cleanExplanation(text: string): string {
  let t = String(text ?? "").trim();
  const lines = t.split("\n");
  if (lines.length > 3) t = lines.slice(0, 2).join("\n") + " " + lines.slice(2).join(" ");
  t = t.replace(/[\\$]/g, "");
  return t.length > POLL_MAX_EXPLANATION ? t.slice(0, POLL_MAX_EXPLANATION - 1).trimEnd() + "…" : t;
}

/** sendPoll body (Bot API 9.6): type=quiz, correct_option_ids, allows_multiple_answers only for a multi-answer item. */
export function toPollParams(chatId: number, it: PollItem): Record<string, unknown> {
  const correct = [...it.correctIds].sort((a, b) => a - b);
  const body: Record<string, unknown> = {
    chat_id: chatId,
    question: it.stem.trim(),
    options: it.options.map((t) => ({ text: t.trim() })),
    type: "quiz",
    is_anonymous: true, // answers are not tracked per user
    correct_option_ids: correct,
  };
  if (correct.length > 1) body.allows_multiple_answers = true;
  const ex = cleanExplanation(it.explanation);
  if (ex) body.explanation = ex;
  return body;
}

/** Stable identity of a question (dedupe in practice_questions). */
export function dedupeKey(
  source: "bank" | "ai",
  stem: string,
  options: string[],
  ref?: string,
): string {
  if (source === "bank" && ref) return `bank:${ref}`;
  return (
    "ai:" +
    createHash("sha1")
      .update(norm(stem) + "|" + options.map(norm).sort().join("|"))
      .digest("hex")
  );
}

// ───────────── subject / topic guess (deterministic, no model) ─────────────

export interface TopicGuess {
  subject: string;
  topic: string | null; // canonical label, null = unknown
  stem: string | null; // substring used to match bank / stored topics
}

const TOPICS: { topic: string; stem: string; re: RegExp }[] = [
  {
    topic: "kvadrat tenglama",
    stem: "kvadrat",
    re: /x\s*(\^2|²)\s*[+\-−]|kvadrat tenglama|квадратн/i,
  },
  { topic: "hosila", stem: "hosila", re: /hosila|производн|f\s*'\s*\(|\bd\/dx\b/i },
  { topic: "integral", stem: "integral", re: /integral|∫|интеграл|\\int/i },
  { topic: "limit", stem: "limit", re: /\blim\b|limit|предел/i },
  { topic: "logarifm", stem: "logarifm", re: /\blog\b|logarifm|логарифм|\bln\b/i },
  {
    topic: "trigonometriya",
    stem: "trigonometr",
    re: /\b(sin|cos|tg|ctg|tan)\b|trigonometr|тригонометр/i,
  },
  { topic: "progressiya", stem: "progress", re: /progressiya|прогресс/i },
  { topic: "tengsizlik", stem: "tengsizlik", re: /tengsizlik|неравенств|[≤≥]/i },
  { topic: "kasr", stem: "kasr", re: /kasr|дроб/i },
  { topic: "foiz", stem: "foiz", re: /foiz|процент|%/i },
  {
    topic: "geometriya",
    stem: "geometr",
    re: /uchburchak|doira|aylana|yuza|perimetr|треугольник|площад/i,
  },
  {
    topic: "chiziqli tenglama",
    stem: "tenglama",
    re: /[a-z]\s*[+\-−]\s*\d+\s*=\s*\d+|tenglama|уравнени/i,
  },
];

export function guessSubjectTopic(statement: string, subject = "matematika"): TopicGuess {
  for (const t of TOPICS)
    if (t.re.test(statement)) return { subject, topic: t.topic, stem: t.stem };
  return { subject, topic: null, stem: null };
}
