import type { PrismaService } from "../../prisma/prisma.service";
import type { DailyRowUpdate, DailyStore } from "../application/daily-store";

/** Prisma implementation of the daily post claim store. */
export class PrismaDailyStore implements DailyStore {
  constructor(private readonly prisma: PrismaService) {}

  async dailyByDate(date: string): Promise<{ id: string } | null> {
    return this.prisma.dailyPost.findUnique({ where: { date } });
  }

  async claimFailed(date: string): Promise<number> {
    const r = await this.prisma.dailyPost.updateMany({
      where: { date, status: "failed" },
      data: { status: "generating", attempts: { increment: 1 }, error: null },
    });
    return r.count;
  }

  async createClaim(date: string): Promise<{ id: string }> {
    return this.prisma.dailyPost.create({ data: { date, status: "generating", attempts: 1 } });
  }

  async updateRow(id: string, data: DailyRowUpdate): Promise<void> {
    await this.prisma.dailyPost.update({ where: { id }, data });
  }

  async deleteRow(id: string): Promise<void> {
    await this.prisma.dailyPost.delete({ where: { id } });
  }
}
