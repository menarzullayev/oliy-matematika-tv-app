import type { PrismaService } from "../../prisma/prisma.service";
import type { SolveJobStore } from "../application/solve-job-store";

/** Prisma implementation of the solve worker's job-table store. */
export class PrismaSolveJobStore implements SolveJobStore {
  constructor(private readonly prisma: PrismaService) {}

  async recoverRunningAfterRestart(now: Date): Promise<number> {
    const r = await this.prisma.aiJob.updateMany({
      where: { status: "running" },
      data: { status: "failed", error: "restart_recovered", finishedAt: now },
    });
    return r.count;
  }

  async runningCount(): Promise<number> {
    return this.prisma.aiJob.count({ where: { status: "running" } });
  }

  async lastJobActivity(): Promise<{ createdAt: Date; finishedAt: Date | null } | null> {
    return this.prisma.aiJob.findFirst({
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, finishedAt: true },
    });
  }

  async ownerIdOf(jobId: string): Promise<string | null> {
    const job = await this.prisma.aiJob.findUnique({
      where: { id: jobId },
      select: { userId: true },
    });
    return job?.userId ?? null;
  }

  async jobMetaOf(jobId: string): Promise<string | null> {
    const job = await this.prisma.aiJob.findUnique({
      where: { id: jobId },
      select: { meta: true },
    });
    return job?.meta ?? null;
  }

  async recordRouterCost(input: {
    userId: string;
    costUsd: number;
    finishedAt: Date;
    intent: string;
    source: string;
    lang: string;
  }): Promise<void> {
    await this.prisma.aiJob.create({
      data: {
        userId: input.userId,
        kind: "router",
        status: "failed",
        error: "router_cost",
        costUsd: input.costUsd,
        finishedAt: input.finishedAt,
        meta: JSON.stringify({ intent: input.intent, source: input.source, lang: input.lang }),
      },
    });
  }
}
