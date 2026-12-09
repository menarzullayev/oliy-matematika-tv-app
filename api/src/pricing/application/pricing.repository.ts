/** Pricing persistence port (Y1-1b, 0008.123). Implemented by PrismaPricingRepository; bound in pricing.module.ts. */
export const PRICING_REPOSITORY = Symbol("PRICING_REPOSITORY");

export interface PlanRecord {
  id: string;
  code: string;
  kind: string;
  name: string;
  description: string;
  amount: number;
  durationDays: number | null;
  tier: string;
  status: string;
  startsAt: Date | null;
  endsAt: Date | null;
  maxPerUser: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PromoRecord {
  id: string;
  code: string;
  percentOff: number | null;
  amountOff: number | null;
  planCode: string | null;
  active: boolean;
  expiresAt: Date | null;
  maxUses: number | null;
  usedCount: number;
  createdAt: Date;
}

export interface PlanInput {
  code: string;
  kind: string;
  name: string;
  description: string;
  amount: number;
  durationDays: number | null;
  tier: string;
  status: string;
  startsAt: Date | null;
  endsAt: Date | null;
  maxPerUser: number | null;
}

export interface PromoInput {
  code: string;
  percentOff: number | null;
  amountOff: number | null;
  planCode: string | null;
  expiresAt: Date | null;
  maxUses: number | null;
}

export interface PricingRepository {
  findPlan(code: string): Promise<PlanRecord | null>;
  createPlan(data: PlanInput): Promise<PlanRecord>;
  updatePlan(code: string, data: Partial<PlanInput>): Promise<PlanRecord>;
  updatePlanStatus(code: string, status: string): Promise<PlanRecord>;
  listPlans(): Promise<PlanRecord[]>;
  /** Plans with status "active" (filtered by the sale window in the service). */
  activePlans(): Promise<PlanRecord[]>;
  /** Purchases counted against maxPerUser: pending and approved requests of this user for this plan. */
  countBought(userId: string, planCode: string): Promise<number>;
  findPromo(code: string): Promise<PromoRecord | null>;
  createPromo(data: PromoInput): Promise<PromoRecord>;
  listPromos(): Promise<PromoRecord[]>;
  /** Atomic: checks and increments one use; false when the promo is not usable at `now`. */
  reservePromo(code: string, now: Date): Promise<boolean>;
  /** Gives back one use of a promo (never below zero). */
  releasePromo(code: string): Promise<void>;
}
