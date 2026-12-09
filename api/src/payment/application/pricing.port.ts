/**
 * Pricing as the payment feature uses it (Y1-1 money, 0008.123). Bound to PricingService in payment.module.ts,
 * so payment code never imports pricing internals.
 */
export const PRICING_PORT = Symbol("PRICING_PORT");

export interface QuoteView {
  plan: string;
  tier: string;
  listPrice: number;
  finalPrice: number;
  appliedPromo: string | null;
  durationDays: number | null;
}

export interface PricingPort {
  /** Price offer for a plan; writes nothing. strictPromo: an unusable promo is a 400 instead of a note. */
  quoteFor(
    userId: string,
    code: string,
    promoCode: unknown,
    now: Date,
    strictPromo: boolean,
  ): Promise<QuoteView>;
  /** Atomic: reserves one use of a promo; false when it is not usable. */
  reservePromo(code: string): Promise<boolean>;
  /** Gives back one use of a promo (never below zero). */
  releasePromo(code: string): Promise<void>;
}
