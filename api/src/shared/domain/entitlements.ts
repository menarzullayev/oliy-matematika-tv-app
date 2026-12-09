/** Muddat va tarif huquqlari hisobi — feature'lar orasida umumiy (shared/domain). */
import { TIER_RANK } from "./tiers";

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
  const expiresAt = new Date(Math.max(...topGrants.map((g) => g.expiresAt!.getTime())));
  return { tier, expiresAt };
}
