import type { ReplyLang } from "./ai-lang";

/** AI kvota va byudjet qarori — sof funksiyalar (DB'siz sinaladi). Fail-closed. */
export const TZ_OFFSET_MS = 5 * 3_600_000; // Toshkent UTC+5 (yozgi vaqt yo'q)

/** Toshkent kuni boshlanishi (UTC Date sifatida). */
export function tashkentDayStart(now: Date): Date {
  const local = new Date(now.getTime() + TZ_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - TZ_OFFSET_MS);
}

/** Toshkent oyi boshlanishi (UTC Date). */
export function tashkentMonthStart(now: Date): Date {
  const local = new Date(now.getTime() + TZ_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - TZ_OFFSET_MS);
}

export function tashkentMonthKey(now: Date): string {
  const local = new Date(now.getTime() + TZ_OFFSET_MS);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}`;
}

// [workstream E] per-intent daily limits (accepted decision): solve 3, explain 5, create 1 per Tashkent day.
export type QuotaIntent = "solve" | "explain" | "create";
export const QUOTA_INTENTS: readonly QuotaIntent[] = ["solve", "explain", "create"];
/** Defaults; the solve limit is overridden by ai_config.daily_free_limit (admin-tunable). */
export const DEFAULT_INTENT_LIMITS: Record<QuotaIntent, number> = { solve: 3, explain: 5, create: 1 };
export const CREATE_MAX_PAGES = 20;
/** Job kind that stores each intent (the daily count is per kind, so intents never eat each other's limit). */
export const KIND_OF_INTENT: Record<QuotaIntent, "image_solve" | "explain" | "create"> = { solve: "image_solve", explain: "explain", create: "create" };
export const isQuotaIntent = (v: unknown): v is QuotaIntent => typeof v === "string" && (QUOTA_INTENTS as readonly string[]).includes(v);

export interface QuotaInput {
  enabled: boolean;
  /** Daily limit of the SOLVE intent (ai_config.daily_free_limit). Other intents use DEFAULT_INTENT_LIMITS / intentLimits. */
  dailyFreeLimit: number;
  /** Which intent is charged (default "solve": the original single-limit behaviour). */
  intent?: QuotaIntent;
  intentLimits?: Partial<Record<QuotaIntent, number>>;
  /** Admins: the daily limit is skipped (the monthly budget still applies). */
  unlimited?: boolean;
  usedToday: number; // bugungi (queued|running|awaiting|done) ishlar — faqat shu intent uchun
  monthlyBudgetUsd: number;
  spentMonthUsd: number; // tugagan ishlarning haqiqiy xarajati
  inFlight: number; // queued|running soni (zaxira)
  estCostUsd: number;
  hasPaidCredit?: boolean; // keyingi bosqich: to'langan balans bepul limitdan keyin ishlatiladi
}

export type QuotaDecision =
  | { allow: true; free: boolean; remainingFree: number }
  | { allow: false; reason: "disabled" | "daily_limit" | "budget" };

/** Daily limit that applies to the intent of this request (garbage limit => 0, fail-closed). */
export function dailyLimitFor(i: Pick<QuotaInput, "intent" | "dailyFreeLimit" | "intentLimits">): number {
  const intent = i.intent ?? "solve";
  const v = intent === "solve" ? i.dailyFreeLimit : (i.intentLimits?.[intent] ?? DEFAULT_INTENT_LIMITS[intent]);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}

export function decideQuota(i: QuotaInput): QuotaDecision {
  if (!i.enabled) return { allow: false, reason: "disabled" };
  const reserved = Math.max(0, i.inFlight) * Math.max(0, i.estCostUsd);
  // byudjet: haqiqiy sarf + kutilayotganlar zaxirasi + shu ish taxmini chegaradan oshmasligi kerak
  if (i.spentMonthUsd + reserved + i.estCostUsd > i.monthlyBudgetUsd) return { allow: false, reason: "budget" };
  if (i.unlimited) return { allow: true, free: true, remainingFree: 9999 };
  const remaining = Math.max(0, dailyLimitFor(i) - i.usedToday);
  if (remaining > 0) return { allow: true, free: true, remainingFree: remaining - 1 };
  if (i.hasPaidCredit) return { allow: true, free: false, remainingFree: 0 };
  return { allow: false, reason: "daily_limit" };
}

// ───────────── user-facing limit messages (Uzbek Latin / Cyrillic / Russian) ─────────────

type ByLang = Record<ReplyLang, string>;
const LIMIT_TEXT: Record<QuotaIntent, ByLang> = {
  solve: {
    uz_latn: "Bugungi bepul limit tugadi: kuniga 3 ta yechim. Ertaga qayta urinib ko'ring.",
    uz_cyrl: "Бугунги бепул ечимлар лимити тугади (кунига 3 та). Эртага қайта уриниб кўринг.",
    ru: "Бесплатный лимит решений на сегодня закончился (3 в день). Попробуйте завтра.",
  },
  explain: {
    uz_latn: "Bugungi bepul limit tugadi: kuniga 5 ta tushuntirish. Ertaga qayta urinib ko'ring.",
    uz_cyrl: "Бугунги бепул тушунтиришлар лимити тугади (кунига 5 та). Эртага қайта уриниб кўринг.",
    ru: "Бесплатный лимит объяснений на сегодня закончился (5 в день). Попробуйте завтра.",
  },
  create: {
    uz_latn: "Bugungi bepul limit tugadi: kuniga 1 ta hujjat (20 betgacha). Ertaga qayta urinib ko'ring.",
    uz_cyrl: "Бугун ҳужжат яратиш лимити тугади (кунига 1 та, 20 бетгача). Эртага қайта уриниб кўринг.",
    ru: "Лимит создания документов на сегодня закончился (1 в день, до 20 страниц). Попробуйте завтра.",
  },
};
const BUDGET_TEXT: ByLang = {
  uz_latn: "Xizmat vaqtincha to'xtatilgan. Keyinroq urinib ko'ring.",
  uz_cyrl: "Хизмат вақтинча тўхтатилган. Кейинроқ уриниб кўринг.",
  ru: "Сервис временно приостановлен. Попробуйте позже.",
};
const DISABLED_TEXT: ByLang = {
  uz_latn: "Bu xizmat hali yoqilmagan. Tez orada ishga tushadi.",
  uz_cyrl: "Бу хизмат ҳали ёқилмаган. Тез орада ишга тушади.",
  ru: "Этот сервис пока не включён. Скоро заработает.",
};

/** Admins (DB role or ROOT_TELEGRAM_IDS) skip the daily limits; the monthly budget still applies. */
export function isAdminUser(u: { role?: string | null; telegramId?: string | null }, rootIds: string = process.env.ROOT_TELEGRAM_IDS ?? ""): boolean {
  if (u.role === "admin" || u.role === "superadmin") return true;
  return !!u.telegramId && rootIds.split(",").map((s) => s.trim()).filter(Boolean).includes(String(u.telegramId));
}

export function quotaDenyReply(reason: "disabled" | "daily_limit" | "budget", intent: QuotaIntent, lang: ReplyLang = "uz_latn"): string {
  return (reason === "daily_limit" ? LIMIT_TEXT[intent] : reason === "budget" ? BUDGET_TEXT : DISABLED_TEXT)[lang];
}
