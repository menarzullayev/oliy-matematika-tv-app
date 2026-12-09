import { BadRequestException, HttpException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { strictBody } from "../common/strict-body";
import { cleanText, dedupeKey } from "../shared/domain/text";
import { canReview, validateReport } from "./moderation";

const DAILY_LIMIT = 10; // per user per day (spam guard)
const DAY = 86_400_000;

@Injectable()
export class ExamReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async submit(userId: string, body: unknown, now = new Date()) {
    const b = strictBody(body, ["examName", "text"] as const);
    const v = validateReport(b);
    if (!v.ok) throw new BadRequestException(v.error);
    const key = dedupeKey(v.text);
    const out = await this.prisma.$transaction(async (tx) => {
      const used = await tx.examReport.count({
        where: { userId, createdAt: { gte: new Date(now.getTime() - DAY) } },
      });
      if (used >= DAILY_LIMIT) return "limit" as const;
      const dup = await tx.examReport.findUnique({
        where: { userId_dedupeKey: { userId, dedupeKey: key } },
      });
      if (dup) return "dup" as const;
      return tx.examReport.create({
        data: { userId, examName: v.examName, text: v.text, dedupeKey: key },
      });
    });
    if (out === "limit") throw new HttpException({ message: "Kunlik limit tugadi" }, 429);
    if (out === "dup") throw new HttpException({ message: "Bu savol allaqachon yuborilgan" }, 409);
    return { id: out.id, status: out.status }; // internal fields are not returned
  }

  /** The user's own submissions (with status). */
  mine(userId: string) {
    return this.prisma.examReport.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, examName: true, status: true, createdAt: true },
    });
  }

  /** Public list: approved ONLY; no submitter identity or internal fields. */
  async publicList(examName?: string) {
    const where: { status: string; examName?: string } = { status: "approved" };
    if (examName) where.examName = cleanText(examName).slice(0, 80);
    return this.prisma.examReport.findMany({
      where,
      orderBy: { reviewedAt: "desc" },
      take: 100,
      select: { id: true, examName: true, text: true, reviewedAt: true },
    });
  }

  // ---------- admin ----------
  adminList(status?: string) {
    return this.prisma.examReport.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: "asc" },
      take: 200,
    });
  }

  async review(adminId: string, id: string, body: unknown) {
    const b = strictBody(body, ["status", "note"] as const);
    const to = typeof b.status === "string" ? b.status : "";
    const note = typeof b.note === "string" ? cleanText(b.note).slice(0, 500) : null;
    const cur = await this.prisma.examReport.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException("Yozuv topilmadi");
    if (!canReview(cur.status, to))
      throw new BadRequestException(`O'tish mumkin emas: ${cur.status} -> ${to || "?"}`);
    // Atomic: only if the status is still what we read (guards concurrent reviews)
    const r = await this.prisma.examReport.updateMany({
      where: { id, status: cur.status },
      data: { status: to, reviewedBy: adminId, reviewNote: note, reviewedAt: new Date() },
    });
    if (r.count !== 1) throw new BadRequestException("Yozuv boshqa tomonidan o'zgartirildi");
    return { id, status: to };
  }
}
