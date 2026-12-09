/**
 * Narx dvigateli — sof funksiyalar (REQ-003 / FEAT-003, DEC-008).
 * Bir nechta model (obuna / bir martalik / freemium-gate) admin orqali sozlanadi va
 * bir vaqtda faol bo'la oladi. Arxitektura qaydi: kompozitsiya NARX/UMUM EKSPLUATATSIYAGA
 * yo'l ochmasligi shart — shuning uchun:
 *   • bitta xaridda faqat BITTA (eng yaxshi) promo qo'llanadi — stack bo'lmaydi;
 *   • yakuniy narx hech qachon manfiy bo'lmaydi va butun so'm;
 *   • o'tgan to'lovlar o'zgarmaydi (narx snapshot'i to'lov yozuvida) — bu modul faqat kelajak uchun;
 *   • bir xil tarifni qayta sotib olish muddatni UZAYTIRADI (ikki hisoblanmaydi, yo'qolmaydi).
 */
import { TIER_RANK } from "../payment/tiers";

export type PlanKind = "subscription" | "one_time" | "freemium_gate";
export type PlanStatus = "draft" | "active" | "paused" | "retired";

export const PLAN_KINDS: readonly PlanKind[] = ["subscription", "one_time", "freemium_gate"];
export const PLAN_STATUSES: readonly PlanStatus[] = ["draft", "active", "paused", "retired"];
export const MAX_AMOUNT = 100_000_000; // 100 mln so'm — xato kiritishdan himoya

export interface PlanLike {
  code: string;
  kind: string;
  amount: number;
  durationDays: number | null;
  tier: string;
  status: string;
  startsAt?: Date | null;
  endsAt?: Date | null;
  maxPerUser?: number | null;
}

export interface Promo {
  code: string;
  percentOff?: number | null;
  amountOff?: number | null;
}

/** Hayot sikli: retired — terminal. */
export const STATUS_TRANSITIONS: Record<PlanStatus, PlanStatus[]> = {
  draft: ["active", "retired"],
  active: ["paused", "retired"],
  paused: ["active", "retired"],
  retired: [],
};

export function canTransition(from: string, to: string): boolean {
  const allowed = STATUS_TRANSITIONS[from as PlanStatus];
  return !!allowed && (allowed as string[]).includes(to);
}

const isInt = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x);

/** Admin kiritgan tarifni tekshiradi; xatolar ro'yxatini qaytaradi (bo'sh = to'g'ri). */
export function validatePlanInput(p: Partial<PlanLike>): string[] {
  const errs: string[] = [];
  if (!p.code || !/^[a-z0-9][a-z0-9_-]{1,39}$/.test(p.code))
    errs.push("code: a-z, 0-9, _ - (2-40 belgi)");
  if (!PLAN_KINDS.includes(p.kind as PlanKind))
    errs.push("kind: subscription | one_time | freemium_gate");
  if (!isInt(p.amount) || p.amount < 0 || p.amount > MAX_AMOUNT)
    errs.push(`amount: 0..${MAX_AMOUNT} butun so'm`);
  if (p.kind === "freemium_gate" && p.amount !== 0)
    errs.push("freemium_gate narxi 0 bo'lishi kerak");
  if (
    p.kind === "subscription" &&
    !(isInt(p.durationDays) && p.durationDays > 0 && p.durationDays <= 3650)
  )
    errs.push("subscription: durationDays 1..3650 kerak");
  if (
    p.kind === "one_time" &&
    p.durationDays != null &&
    !(isInt(p.durationDays) && p.durationDays > 0)
  )
    errs.push("one_time: durationDays bo'sh yoki musbat butun");
  if (!p.tier || !(p.tier in TIER_RANK)) errs.push("tier: free | standart | pro");
  if (p.startsAt && p.endsAt && p.startsAt >= p.endsAt)
    errs.push("startsAt endsAt'dan oldin bo'lishi kerak");
  if (p.maxPerUser != null && !(isInt(p.maxPerUser) && p.maxPerUser > 0))
    errs.push("maxPerUser: musbat butun yoki bo'sh");
  return errs;
}

export interface PurchasableResult {
  ok: boolean;
  reason?: "not_active" | "not_started" | "ended" | "limit_reached";
}

/** Tarif hozir shu foydalanuvchiga sotilishi mumkinmi. */
export function isPurchasable(
  plan: PlanLike,
  now: Date,
  userPurchaseCount: number,
): PurchasableResult {
  if (plan.status !== "active") return { ok: false, reason: "not_active" };
  if (plan.startsAt && now < plan.startsAt) return { ok: false, reason: "not_started" };
  if (plan.endsAt && now >= plan.endsAt) return { ok: false, reason: "ended" };
  if (plan.maxPerUser != null && userPurchaseCount >= plan.maxPerUser)
    return { ok: false, reason: "limit_reached" };
  return { ok: true };
}

export interface Quote {
  listPrice: number;
  discount: number;
  finalPrice: number;
  appliedPromo: string | null;
}

function promoDiscount(list: number, p: Promo): number {
  let d = 0;
  if (
    typeof p.percentOff === "number" &&
    Number.isFinite(p.percentOff) &&
    p.percentOff > 0 &&
    p.percentOff <= 100
  ) {
    d = Math.max(d, Math.round((list * p.percentOff) / 100));
  }
  if (typeof p.amountOff === "number" && Number.isFinite(p.amountOff) && p.amountOff > 0) {
    d = Math.max(d, Math.floor(p.amountOff));
  }
  return Math.min(list, d);
}

/** Narx taklifi. Faqat bitta eng katta chegirma qo'llanadi (stack YO'Q). */
export function quote(plan: Pick<PlanLike, "amount">, promos: Promo[] = []): Quote {
  const list = isInt(plan.amount) && plan.amount > 0 ? plan.amount : 0;
  let best = 0;
  let bestCode: string | null = null;
  for (const p of promos) {
    const d = promoDiscount(list, p);
    if (d > best) {
      best = d;
      bestCode = p.code;
    }
  }
  return { listPrice: list, discount: best, finalPrice: list - best, appliedPromo: bestCode };
}

export interface Grant {
  tier: string;
  startsAt: Date;
  /** null = muddatsiz */
  expiresAt: Date | null;
}

const DAY = 86_400_000;

/** Bir xil tarifni qayta olish: joriy muddat tugamagan bo'lsa undan, aks holda hozirdan uzaytiriladi. */
export function extendExpiry(current: Date | null, now: Date, durationDays: number): Date {
  const base = current && current > now ? current : now;
  return new Date(base.getTime() + Math.max(0, durationDays) * DAY);
}

export interface Entitlement {
  tier: string;
  expiresAt: Date | null;
}

/**
 * Bir nechta faol grant'lardan eng yuqori tier'ni aniqlaydi. Grant'lar bir-birini
 * jimgina almashtirmaydi: eng yuqori tier'ning eng kech tugash muddati olinadi.
 */
export function composeEntitlements(grants: Grant[], now: Date): Entitlement {
  const live = grants.filter(
    (g) => g.startsAt <= now && (g.expiresAt === null || g.expiresAt > now) && g.tier in TIER_RANK,
  );
  if (live.length === 0) return { tier: "free", expiresAt: null };
  const top = Math.max(...live.map((g) => TIER_RANK[g.tier]));
  const topGrants = live.filter((g) => TIER_RANK[g.tier] === top);
  const tier = topGrants[0].tier;
  if (topGrants.some((g) => g.expiresAt === null)) return { tier, expiresAt: null };
  const expiresAt = new Date(Math.max(...topGrants.map((g) => (g.expiresAt as Date).getTime())));
  return { tier, expiresAt };
}
