import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  PlanInput,
  PlanRecord,
  PricingRepository,
  PromoInput,
  PromoRecord,
} from "../application/pricing.repository";

/** Prisma adapter of the pricing port. Queries are the same ones the service issued before the split. */
@Injectable()
export class PrismaPricingRepository implements PricingRepository {
  constructor(private readonly prisma: PrismaService) {}

  findPlan(code: string): Promise<PlanRecord | null> {
    return this.prisma.pricingPlan.findUnique({ where: { code } });
  }

  createPlan(data: PlanInput): Promise<PlanRecord> {
    return this.prisma.pricingPlan.create({ data });
  }

  updatePlan(code: string, data: Partial<PlanInput>): Promise<PlanRecord> {
    return this.prisma.pricingPlan.update({ where: { code }, data });
  }

  updatePlanStatus(code: string, status: string): Promise<PlanRecord> {
    return this.prisma.pricingPlan.update({ where: { code }, data: { status } });
  }

  listPlans(): Promise<PlanRecord[]> {
    return this.prisma.pricingPlan.findMany({ orderBy: { createdAt: "desc" } });
  }

  activePlans(): Promise<PlanRecord[]> {
    return this.prisma.pricingPlan.findMany({ where: { status: "active" } });
  }

  countBought(userId: string, planCode: string): Promise<number> {
    return this.prisma.paymentRequest.count({
      where: { userId, planCode, status: { in: ["pending", "approved"] } },
    });
  }

  findPromo(code: string): Promise<PromoRecord | null> {
    return this.prisma.pricingPromo.findUnique({ where: { code } });
  }

  createPromo(data: PromoInput): Promise<PromoRecord> {
    return this.prisma.pricingPromo.create({ data });
  }

  listPromos(): Promise<PromoRecord[]> {
    return this.prisma.pricingPromo.findMany({ orderBy: { createdAt: "desc" } });
  }

  reservePromo(code: string, now: Date): Promise<boolean> {
    // SQLite runs the transaction one statement at a time, so the check and the increment cannot interleave.
    return this.prisma.$transaction(async (tx) => {
      const pr = await tx.pricingPromo.findUnique({ where: { code } });
      if (!pr || !pr.active || (pr.expiresAt && pr.expiresAt <= now)) return false;
      if (pr.maxUses != null && pr.usedCount >= pr.maxUses) return false;
      await tx.pricingPromo.update({ where: { code }, data: { usedCount: { increment: 1 } } });
      return true;
    });
  }

  async releasePromo(code: string): Promise<void> {
    await this.prisma.pricingPromo.updateMany({
      where: { code, usedCount: { gt: 0 } },
      data: { usedCount: { decrement: 1 } },
    });
  }
}
