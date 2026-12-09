import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  ExamReportRow,
  ExamReportsRepository,
  SubmitOutcome,
} from "../application/exam-reports.repository";

/** Prisma adapter of the exam-reports port. Returns Prisma rows as they are; select and include stay as before. */
@Injectable()
export class PrismaExamReportsRepository implements ExamReportsRepository {
  constructor(private readonly prisma: PrismaService) {}

  submitWithDailyLimit(input: {
    userId: string;
    examName: string;
    text: string;
    dedupeKey: string;
    windowStart: Date;
    dailyLimit: number;
  }): Promise<SubmitOutcome> {
    return this.prisma.$transaction(async (tx) => {
      const used = await tx.examReport.count({
        where: { userId: input.userId, createdAt: { gte: input.windowStart } },
      });
      if (used >= input.dailyLimit) return { kind: "limit" as const };
      const dup = await tx.examReport.findUnique({
        where: { userId_dedupeKey: { userId: input.userId, dedupeKey: input.dedupeKey } },
      });
      if (dup) return { kind: "duplicate" as const };
      const row = await tx.examReport.create({
        data: {
          userId: input.userId,
          examName: input.examName,
          text: input.text,
          dedupeKey: input.dedupeKey,
        },
      });
      return { kind: "created" as const, row };
    });
  }

  findMine(userId: string) {
    return this.prisma.examReport.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, examName: true, status: true, createdAt: true },
    });
  }

  findApprovedPublic(examName: string | undefined) {
    const where: { status: string; examName?: string } = { status: "approved" };
    if (examName !== undefined) where.examName = examName;
    return this.prisma.examReport.findMany({
      where,
      orderBy: { reviewedAt: "desc" },
      take: 100,
      select: { id: true, examName: true, text: true, reviewedAt: true },
    });
  }

  listForAdmin(status: string | undefined): Promise<ExamReportRow[]> {
    return this.prisma.examReport.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: "asc" },
      take: 200,
    });
  }

  findById(id: string): Promise<ExamReportRow | null> {
    return this.prisma.examReport.findUnique({ where: { id } });
  }

  async reviewIfStatusUnchanged(input: {
    id: string;
    fromStatus: string;
    toStatus: string;
    reviewedBy: string;
    reviewNote: string | null;
    reviewedAt: Date;
  }): Promise<boolean> {
    // Atomic: only if the status is still what the caller read (guards concurrent reviews)
    const r = await this.prisma.examReport.updateMany({
      where: { id: input.id, status: input.fromStatus },
      data: {
        status: input.toStatus,
        reviewedBy: input.reviewedBy,
        reviewNote: input.reviewNote,
        reviewedAt: input.reviewedAt,
      },
    });
    return r.count === 1;
  }
}
