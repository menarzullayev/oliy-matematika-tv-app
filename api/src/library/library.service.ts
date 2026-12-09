import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { strictBody } from "../common/strict-body";
import { cleanText, dedupeKey } from "../exam-reports/moderation";

/** Problem library (REQ-006 / FEAT-006): approved-only public search; user suggestions are moderated. */
export const SUGGEST_FIELDS = ["topic", "statement", "steps", "finalAnswer"] as const;
const DAY = 86_400_000;
const DAILY_SUGGEST_LIMIT = 10;

export interface Cleaned {
  topic: string;
  statement: string;
  steps: string[];
  finalAnswer: string;
}

export function validateProblem(
  b: Partial<Record<(typeof SUGGEST_FIELDS)[number], unknown>>,
): Cleaned | string {
  if (
    typeof b.topic !== "string" ||
    typeof b.statement !== "string" ||
    typeof b.finalAnswer !== "string"
  )
    return "topic, statement, finalAnswer: matn kerak";
  const topic = cleanText(b.topic).replace(/\n/g, " ");
  const statement = cleanText(b.statement);
  const finalAnswer = cleanText(b.finalAnswer);
  if (topic.length < 2 || topic.length > 60) return "topic: 2..60 belgi";
  if (statement.length < 10 || statement.length > 2000) return "statement: 10..2000 belgi";
  if (finalAnswer.length < 1 || finalAnswer.length > 500) return "finalAnswer: 1..500 belgi";
  if (!Array.isArray(b.steps) || !b.steps.every((s) => typeof s === "string"))
    return "steps: matn massivi";
  const steps = (b.steps as string[]).map((s) => cleanText(s).slice(0, 2000)).filter(Boolean);
  if (steps.length < 2 || steps.length > 40)
    return "steps: 2..40 qadam (faqat javob qabul qilinmaydi)";
  return { topic, statement, steps, finalAnswer };
}

/** Prisma `contains` already escapes LIKE wildcards (verified by e2e); here: clean + length cap only. */
export function likeSafe(q: string): string {
  return cleanText(q).slice(0, 80);
}

@Injectable()
export class LibraryService {
  constructor(private readonly prisma: PrismaService) {}

  async suggest(userId: string, body: unknown, now = new Date()) {
    const v = validateProblem(strictBody(body, SUGGEST_FIELDS));
    if (typeof v === "string") throw new BadRequestException(v);
    const key = dedupeKey(v.statement);
    const out = await this.prisma.$transaction(async (tx) => {
      const used = await tx.libraryProblem.count({
        where: { suggestedBy: userId, createdAt: { gte: new Date(now.getTime() - DAY) } },
      });
      if (used >= DAILY_SUGGEST_LIMIT) return "limit" as const;
      if (await tx.libraryProblem.findUnique({ where: { dedupeKey: key } })) return "dup" as const;
      return tx.libraryProblem.create({
        data: {
          topic: v.topic,
          statement: v.statement,
          steps: JSON.stringify(v.steps),
          finalAnswer: v.finalAnswer,
          dedupeKey: key,
          suggestedBy: userId,
        },
      });
    });
    if (out === "limit") throw new HttpException({ message: "Kunlik limit tugadi" }, 429);
    if (out === "dup") throw new ConflictException("Bu masala allaqachon mavjud");
    return { id: out.id, status: out.status };
  }

  async search(q?: string, topic?: string, page = 1) {
    const where: Record<string, unknown> = { status: "approved" };
    if (topic) where.topic = cleanText(topic).slice(0, 60);
    const needle = q ? likeSafe(q) : "";
    const p = Math.max(1, Math.min(100, Math.floor(Number(page)) || 1));
    const select = {
      id: true,
      topic: true,
      statement: true,
      steps: true,
      finalAnswer: true,
      createdAt: true,
    } as const;
    const fmt = <T extends { steps: string }>(rows: T[]) =>
      rows.map((r) => ({ ...r, steps: JSON.parse(r.steps) as string[] }));
    // Prisma/SQLite `contains` does NOT escape LIKE wildcards ("%" would match everything — verified by e2e),
    // so a needle containing % or _ is matched literally in JS over a bounded candidate set.
    if (needle.includes("%") || needle.includes("_") || needle.includes("\\")) {
      const cand = await this.prisma.libraryProblem.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 2000,
        select,
      });
      const n = needle.toLowerCase();
      const hit = cand.filter(
        (r) => r.statement.toLowerCase().includes(n) || r.topic.toLowerCase().includes(n),
      );
      return fmt(hit.slice((p - 1) * 20, p * 20));
    }
    const rows = await this.prisma.libraryProblem.findMany({
      where: needle
        ? { ...where, OR: [{ statement: { contains: needle } }, { topic: { contains: needle } }] }
        : where,
      orderBy: { createdAt: "desc" },
      skip: (p - 1) * 20,
      take: 20,
      select,
    });
    return fmt(rows);
  }

  // ---------- admin ----------
  adminList(status?: string) {
    return this.prisma.libraryProblem.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: "asc" },
      take: 200,
    });
  }

  async review(adminId: string, id: string, body: unknown) {
    const b = strictBody(body, ["status"] as const);
    const to = b.status;
    if (to !== "approved" && to !== "rejected")
      throw new BadRequestException("status: approved | rejected");
    const r = await this.prisma.libraryProblem.updateMany({
      where: { id, status: "pending" }, // faqat ko'rilmagan; ko'rib chiqilgan qayta o'zgarmaydi
      data: { status: to, reviewedBy: adminId },
    });
    if (r.count === 1) return { id, status: to };
    if (!(await this.prisma.libraryProblem.findUnique({ where: { id } })))
      throw new NotFoundException("Topilmadi");
    throw new BadRequestException("Yozuv allaqachon ko'rib chiqilgan");
  }
}
