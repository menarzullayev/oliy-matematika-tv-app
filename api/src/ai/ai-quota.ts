import type { ReplyLang } from "./ai-lang";

/** AI kvota va byudjet qarori — sof funksiyalar (DB'siz sinaladi). Fail-closed. */
export const TZ_OFFSET_MS = 5 * 3_600_000; // Toshkent UTC+5 (yozgi vaqt yo'q)

/** Toshkent kuni boshlanishi (UTC Date sifatida). */
export function tashkentDayStart(now: Date): Date {
  const local = new Date(now.getTime() + TZ_OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - TZ_OFFSET_MS,
  );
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
export const DEFAULT_INTENT_LIMITS: Record<QuotaIntent, number> = {
  solve: 3,
  explain: 5,
  create: 1,
};
export const CREATE_MAX_PAGES = 20;
/** Job kind that stores each intent (the daily count is per kind, so intents never eat each other's limit). */
export const KIND_OF_INTENT: Record<QuotaIntent, "image_solve" | "explain" | "create"> = {
  solve: "image_solve",
  explain: "explain",
  create: "create",
};
export const isQuotaIntent = (v: unknown): v is QuotaIntent =>
  typeof v === "string" && (QUOTA_INTENTS as readonly string[]).includes(v);

// [workstream P] Pro plan (decision 7b): per Tashkent day solve 10 / explain 15 / create 2, plus a weekly cap of 50 solves
// (Mon-Sun, Tashkent). Pro is never worse than free: the daily limit is max(Pro limit, free limit).
export type Plan = "free" | "pro";
export const PRO_INTENT_LIMITS: Record<QuotaIntent, number> = { solve: 10, explain: 15, create: 2 };
export const PRO_WEEKLY_SOLVE_CAP = 50;

/** Tashkent week start: Monday 00:00 (UTC Date). */
export function tashkentWeekStart(now: Date): Date {
  const local = new Date(now.getTime() + TZ_OFFSET_MS);
  const sinceMonday = (local.getUTCDay() + 6) % 7; // Sun=0 -> 6, Mon=1 -> 0
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - sinceMonday) -
      TZ_OFFSET_MS,
  );
}

export interface QuotaInput {
  /** [workstream P] "free" (default) | "pro". Pro: higher daily limits + weekly solve cap. */
  plan?: Plan;
  /** [workstream P] Pro only: solve jobs counted since Monday 00:00 Tashkent (undefined = 0). */
  usedThisWeek?: number;
  /** [workstream P] Pro weekly solve cap override (default PRO_WEEKLY_SOLVE_CAP). */
  weeklySolveCap?: number;
  /** [workstream P] Free plan only: referral/bonus attempts the user still owns. Used ONLY after the daily free limit is exhausted. */
  bonusAttempts?: number;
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

export type DenyReason = "disabled" | "daily_limit" | "budget" | "weekly_limit";
export type QuotaDecision =
  | { allow: true; free: boolean; remainingFree: number; bonus?: true } // bonus: true => the caller MUST consume one bonus attempt
  | { allow: false; reason: DenyReason };

/** Daily limit that applies to the intent of this request (garbage limit => 0, fail-closed). */
export function dailyLimitFor(
  i: Pick<QuotaInput, "intent" | "dailyFreeLimit" | "intentLimits" | "plan">,
): number {
  const intent = i.intent ?? "solve";
  const v =
    intent === "solve"
      ? i.dailyFreeLimit
      : (i.intentLimits?.[intent] ?? DEFAULT_INTENT_LIMITS[intent]);
  const free = Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
  return i.plan === "pro" ? Math.max(PRO_INTENT_LIMITS[intent], free) : free;
}

export function decideQuota(i: QuotaInput): QuotaDecision {
  if (!i.enabled) return { allow: false, reason: "disabled" };
  const reserved = Math.max(0, i.inFlight) * Math.max(0, i.estCostUsd);
  // byudjet: haqiqiy sarf + kutilayotganlar zaxirasi + shu ish taxmini chegaradan oshmasligi kerak
  if (i.spentMonthUsd + reserved + i.estCostUsd > i.monthlyBudgetUsd)
    return { allow: false, reason: "budget" };
  if (i.unlimited) return { allow: true, free: true, remainingFree: 9999 };
  const plan: Plan = i.plan === "pro" ? "pro" : "free";
  let weeklyLeft = Infinity;
  if (plan === "pro" && (i.intent ?? "solve") === "solve") {
    const cap = Number.isFinite(i.weeklySolveCap)
      ? Math.max(0, Math.floor(i.weeklySolveCap as number))
      : PRO_WEEKLY_SOLVE_CAP;
    const used = i.usedThisWeek ?? 0;
    if (!Number.isFinite(used) || used >= cap) return { allow: false, reason: "weekly_limit" }; // waiting for tomorrow does not help: checked first
    weeklyLeft = cap - used;
  }
  const remaining = Math.max(0, dailyLimitFor({ ...i, plan }) - i.usedToday);
  if (remaining > 0)
    return { allow: true, free: true, remainingFree: Math.min(remaining, weeklyLeft) - 1 };
  // [workstream P] bonus attempts only for the free plan and only once the daily free limit is used up
  if (plan === "free" && Number.isFinite(i.bonusAttempts) && (i.bonusAttempts as number) > 0)
    return { allow: true, free: false, remainingFree: 0, bonus: true };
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
    uz_latn:
      "Bugungi bepul limit tugadi: kuniga 1 ta hujjat (20 betgacha). Ertaga qayta urinib ko'ring.",
    uz_cyrl:
      "Бугун ҳужжат яратиш лимити тугади (кунига 1 та, 20 бетгача). Эртага қайта уриниб кўринг.",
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
export function isAdminUser(
  u: { role?: string | null; telegramId?: string | null },
  rootIds: string = process.env.ROOT_TELEGRAM_IDS ?? "",
): boolean {
  if (u.role === "admin" || u.role === "superadmin") return true;
  return (
    !!u.telegramId &&
    rootIds
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .includes(String(u.telegramId))
  );
}

// [workstream P] Pro users hit different limits: their messages must not say "3 per day"
const PRO_LIMIT_TEXT: Record<QuotaIntent, ByLang> = {
  solve: {
    uz_latn: `Bugungi Pro limiti tugadi: kuniga ${PRO_INTENT_LIMITS.solve} ta yechim. Ertaga qayta urinib ko'ring.`,
    uz_cyrl: `Бугунги Pro лимити тугади: кунига ${PRO_INTENT_LIMITS.solve} та ечим. Эртага қайта уриниб кўринг.`,
    ru: `Дневной лимит Pro закончился: ${PRO_INTENT_LIMITS.solve} решений в день. Попробуйте завтра.`,
  },
  explain: {
    uz_latn: `Bugungi Pro limiti tugadi: kuniga ${PRO_INTENT_LIMITS.explain} ta tushuntirish. Ertaga qayta urinib ko'ring.`,
    uz_cyrl: `Бугунги Pro лимити тугади: кунига ${PRO_INTENT_LIMITS.explain} та тушунтириш. Эртага қайта уриниб кўринг.`,
    ru: `Дневной лимит Pro закончился: ${PRO_INTENT_LIMITS.explain} объяснений в день. Попробуйте завтра.`,
  },
  create: {
    uz_latn: `Bugungi Pro limiti tugadi: kuniga ${PRO_INTENT_LIMITS.create} ta hujjat. Ertaga qayta urinib ko'ring.`,
    uz_cyrl: `Бугунги Pro лимити тугади: кунига ${PRO_INTENT_LIMITS.create} та ҳужжат. Эртага қайта уриниб кўринг.`,
    ru: `Дневной лимит Pro закончился: ${PRO_INTENT_LIMITS.create} документа в день. Попробуйте завтра.`,
  },
};
const WEEKLY_TEXT: ByLang = {
  uz_latn: `Pro haftalik limiti tugadi: haftasiga ${PRO_WEEKLY_SOLVE_CAP} ta yechim. Limit dushanba kuni (Toshkent vaqti) yangilanadi.`,
  uz_cyrl: `Pro ҳафталик лимити тугади: ҳафтасига ${PRO_WEEKLY_SOLVE_CAP} та ечим. Лимит душанба куни (Тошкент вақти) янгиланади.`,
  ru: `Недельный лимит Pro закончился: ${PRO_WEEKLY_SOLVE_CAP} решений в неделю. Лимит обновится в понедельник (по Ташкенту).`,
};

export function quotaDenyReply(
  reason: DenyReason,
  intent: QuotaIntent,
  lang: ReplyLang = "uz_latn",
  plan: Plan = "free",
): string {
  if (reason === "weekly_limit") return WEEKLY_TEXT[lang];
  if (reason === "daily_limit") return (plan === "pro" ? PRO_LIMIT_TEXT : LIMIT_TEXT)[intent][lang];
  return (reason === "budget" ? BUDGET_TEXT : DISABLED_TEXT)[lang];
}
