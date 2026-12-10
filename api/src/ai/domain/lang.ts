/**
 * Reply-language (script) detection for the AI bot. Pure functions, no I/O.
 * Languages: Uzbek Latin, Uzbek Cyrillic, Russian. Detected from the user's first text
 * message, stored on the user (`User.replyLang`) and changeable with /til.
 */
export type ReplyLang = "uz_latn" | "uz_cyrl" | "ru";
export const REPLY_LANGS: readonly ReplyLang[] = ["uz_latn", "uz_cyrl", "ru"];
export const DEFAULT_REPLY_LANG: ReplyLang = "uz_latn";

export function isReplyLang(v: unknown): v is ReplyLang {
  return typeof v === "string" && (REPLY_LANGS as readonly string[]).includes(v);
}

/** Math tokens that look like words but say nothing about the user's language. */
const MATH_TOKENS = new Set([
  "sin",
  "cos",
  "tan",
  "tg",
  "ctg",
  "cot",
  "log",
  "ln",
  "lg",
  "lim",
  "sqrt",
  "exp",
  "max",
  "min",
  "arcsin",
  "arccos",
  "arctan",
  "arctg",
  "sh",
  "ch",
  "th",
  "dx",
  "dy",
  "dz",
  "dt",
  "mod",
  "det",
  "sum",
]);

/** Cyrillic words that are Uzbek and not Russian (letters ў қ ғ ҳ are scored separately). */
const UZ_CYRL_WORDS = new Set([
  "салом",
  "ассалому",
  "алайкум",
  "алейкум",
  "ечинг",
  "ечиб",
  "ечиш",
  "топинг",
  "тенглама",
  "рахмат",
  "раҳмат",
  "масала",
  "масалани",
  "керак",
  "қандай",
  "нима",
  "учун",
  "билан",
  "эмас",
  "йўқ",
  "ҳа",
  "берсангиз",
  "илтимос",
  "хайр",
  "яхшими",
  "мисол",
  "ҳисобланг",
  "хисобланг",
  "исботланг",
  "ёрдам",
]);

const RU_WORDS = new Set([
  "привет",
  "здравствуйте",
  "реши",
  "решите",
  "найди",
  "найдите",
  "вычисли",
  "вычислите",
  "пожалуйста",
  "спасибо",
  "задача",
  "задачу",
  "уравнение",
  "что",
  "как",
  "это",
  "помоги",
  "помогите",
  "докажи",
  "сколько",
  "чему",
  "равно",
  "здравствуй",
  "добрый",
  "день",
]);

/** Count words (>= 2 letters) per script, ignoring math function names and single-letter variables. */
function scriptCounts(text: string): { latin: number; cyrillic: number; cyrWords: string[] } {
  let latin = 0;
  let cyrillic = 0;
  const cyrWords: string[] = [];
  for (const w of text.match(/\p{L}+/gu) ?? []) {
    const lw = w.toLowerCase();
    if (w.length < 2 || MATH_TOKENS.has(lw)) continue;
    const isLatin = /^\p{Script=Latin}+$/u.test(w);
    const isCyr = /^\p{Script=Cyrillic}+$/u.test(w);
    if (isLatin) latin += w.length;
    else if (isCyr) {
      cyrillic += w.length;
      cyrWords.push(lw);
    }
  }
  return { latin, cyrillic, cyrWords };
}

/**
 * Detect the script/language of one message. Returns null when there is no evidence
 * (empty text, digits/formulas only, emoji only, a perfect Latin/Cyrillic tie), so the caller
 * keeps waiting for a message that says something. English text is reported as uz_latn
 * (the bot's Latin default).
 */
export function detectReplyLang(text: string): ReplyLang | null {
  if (typeof text !== "string" || !text.trim()) return null;
  const { latin, cyrillic, cyrWords } = scriptCounts(text.slice(0, 2000));
  if (latin === 0 && cyrillic === 0) return null;
  if (latin === cyrillic) return null;
  if (latin > cyrillic) return "uz_latn";
  const lower = text.toLowerCase();
  let uz = (lower.match(/[ўқғҳ]/g) ?? []).length * 3;
  let ru = (lower.match(/[ыщь]/g) ?? []).length * 3;
  for (const w of cyrWords) {
    if (UZ_CYRL_WORDS.has(w)) uz += 2;
    if (RU_WORDS.has(w)) ru += 2;
  }
  return uz > ru ? "uz_cyrl" : "ru";
}

/** Language to answer in: the stored choice, else Telegram's language_code hint (ru), else Uzbek Latin. */
export function resolveReplyLang(
  stored: string | null | undefined,
  tgLanguage?: string | null,
): ReplyLang {
  if (isReplyLang(stored)) return stored;
  if (typeof tgLanguage === "string" && /^ru(\b|-|_)/i.test(tgLanguage.trim())) return "ru";
  return DEFAULT_REPLY_LANG;
}
