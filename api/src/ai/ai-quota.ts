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

export interface QuotaInput {
  enabled: boolean;
  dailyFreeLimit: number;
  usedToday: number; // bugungi (queued|running|done) ishlar
  monthlyBudgetUsd: number;
  spentMonthUsd: number; // tugagan ishlarning haqiqiy xarajati
  inFlight: number; // queued|running soni (zaxira)
  estCostUsd: number;
  hasPaidCredit?: boolean; // keyingi bosqich: to'langan balans bepul limitdan keyin ishlatiladi
}

export type QuotaDecision =
  | { allow: true; free: boolean; remainingFree: number }
  | { allow: false; reason: "disabled" | "daily_limit" | "budget" };

export function decideQuota(i: QuotaInput): QuotaDecision {
  if (!i.enabled) return { allow: false, reason: "disabled" };
  const reserved = Math.max(0, i.inFlight) * Math.max(0, i.estCostUsd);
  // byudjet: haqiqiy sarf + kutilayotganlar zaxirasi + shu ish taxmini chegaradan oshmasligi kerak
  if (i.spentMonthUsd + reserved + i.estCostUsd > i.monthlyBudgetUsd) return { allow: false, reason: "budget" };
  const remaining = Math.max(0, i.dailyFreeLimit - i.usedToday);
  if (remaining > 0) return { allow: true, free: true, remainingFree: remaining - 1 };
  if (i.hasPaidCredit) return { allow: true, free: false, remainingFree: 0 };
  return { allow: false, reason: "daily_limit" };
}
