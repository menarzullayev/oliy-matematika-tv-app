/**
 * Money through the ports (Y1-1b): the pricing service and the payment-admin review run against fake repositories,
 * so the application logic is checked without a database.
 */
import { expect, test } from "vitest";
import { PricingService } from "../src/pricing/application/pricing.service.ts";
import { PaymentAdminService } from "../src/payment/application/payment-admin.service.ts";

const plan = {
  id: "p1",
  code: "std-m",
  kind: "subscription",
  name: "Standart",
  description: "",
  amount: 50000,
  durationDays: 30,
  tier: "standart",
  status: "active",
  startsAt: null,
  endsAt: null,
  maxPerUser: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

test("pricing port: a valid promo gives the discounted price and the promo code", async () => {
  const repo = {
    findPlan: async () => plan,
    countBought: async () => 0,
    findPromo: async () => ({
      code: "PROMO1",
      percentOff: 10,
      amountOff: null,
      planCode: null,
      active: true,
      expiresAt: null,
      maxUses: null,
      usedCount: 0,
    }),
  };
  const svc = new PricingService(repo);
  const q = await svc.quoteFor("u1", "std-m", "promo1", new Date("2026-01-01T00:00:00Z"), true);
  expect(q.finalPrice).toBe(45000);
  expect(q.appliedPromo).toBe("PROMO1");
});

test("payment-admin port: rejecting a request releases its promo through the pricing port", async () => {
  const released = [];
  const repo = {
    findRequest: async () => ({
      id: "r1",
      userId: "u1",
      promoCode: "PROMO1",
      status: "pending",
      tier: "standart",
    }),
    flipPending: async () => ({ count: 1 }),
  };
  const pricing = { releasePromo: async (code) => released.push(code) };
  const svc = new PaymentAdminService(repo, pricing);
  const out = await svc.review("r1", "admin1", { status: "rejected" });
  expect(out).toEqual({ id: "r1", status: "rejected" });
  expect(released).toEqual(["PROMO1"]);
});
