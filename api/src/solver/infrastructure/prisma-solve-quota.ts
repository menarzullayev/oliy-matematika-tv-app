import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { ActiveSubscription, SolveQuotaPort } from "../application/solve-quota.port";

/** Attempts that count against the daily limit. "failed" does not: the quota is returned. */
const COUNTED = ["pending", "solved", "not_a_problem", "check_unsupported", "unreadable"];

@Injectable()
export class PrismaSolveQuota implements SolveQuotaPort {
  constructor(private readonly prisma: PrismaService) {}

  activeSubscriptions(userId: string): Promise<ActiveSubscription[]> {
    return this.prisma.subscription.findMany({ where: { userId, status: "active" } });
  }

  reserve(userId: string, since: Date, limit: number): Promise<{ id: string } | null> {
    return this.prisma.$transaction(async (tx) => {
      const used = await tx.solveLog.count({
        where: { userId, status: { in: COUNTED }, createdAt: { gte: since } },
      });
      if (used >= limit) return null;
      const log = await tx.solveLog.create({ data: { userId, status: "pending" } });
      return { id: log.id };
    });
  }

  async complete(id: string, status: string, verified: boolean): Promise<void> {
    await this.prisma.solveLog.update({ where: { id }, data: { status, verified } });
  }

  async fail(id: string): Promise<void> {
    await this.prisma.solveLog.update({ where: { id }, data: { status: "failed" } });
  }
}
