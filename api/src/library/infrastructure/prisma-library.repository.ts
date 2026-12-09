import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  ApprovedSearch,
  LibraryProblemView,
  LibraryRepository,
  SuggestOutcome,
} from "../application/library.repository";
import type { Cleaned } from "../domain/problem";

const SELECT = {
  id: true,
  topic: true,
  statement: true,
  steps: true,
  finalAnswer: true,
  createdAt: true,
} as const;

/** Prisma adapter of the library port. Persistence details (JSON steps, Prisma filters) stay here. */
@Injectable()
export class PrismaLibraryRepository implements LibraryRepository {
  constructor(private readonly prisma: PrismaService) {}

  suggestIfAllowed(input: {
    problem: Cleaned;
    dedupeKey: string;
    userId: string;
    since: Date;
    limit: number;
  }): Promise<SuggestOutcome> {
    const { problem: v, dedupeKey: key, userId, since, limit } = input;
    return this.prisma.$transaction(async (tx) => {
      const used = await tx.libraryProblem.count({
        where: { suggestedBy: userId, createdAt: { gte: since } },
      });
      if (used >= limit) return "limit" as const;
      if (await tx.libraryProblem.findUnique({ where: { dedupeKey: key } })) return "dup" as const;
      const row = await tx.libraryProblem.create({
        data: {
          topic: v.topic,
          statement: v.statement,
          steps: JSON.stringify(v.steps),
          finalAnswer: v.finalAnswer,
          dedupeKey: key,
          suggestedBy: userId,
        },
      });
      return { id: row.id, status: row.status };
    });
  }

  async searchApproved({ topic, needle, page }: ApprovedSearch): Promise<LibraryProblemView[]> {
    const where: Record<string, unknown> = { status: "approved" };
    if (topic) where.topic = topic;
    const fmt = <T extends { steps: string }>(rows: T[]) =>
      rows.map((r) => ({ ...r, steps: JSON.parse(r.steps) as string[] }));
    // Prisma/SQLite `contains` does NOT escape LIKE wildcards ("%" would match everything — verified by e2e),
    // so a needle containing % or _ is matched literally in JS over a bounded candidate set.
    if (needle.includes("%") || needle.includes("_") || needle.includes("\\")) {
      const cand = await this.prisma.libraryProblem.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 2000,
        select: SELECT,
      });
      const n = needle.toLowerCase();
      const hit = cand.filter(
        (r) => r.statement.toLowerCase().includes(n) || r.topic.toLowerCase().includes(n),
      );
      return fmt(hit.slice((page - 1) * 20, page * 20));
    }
    const rows = await this.prisma.libraryProblem.findMany({
      where: needle
        ? { ...where, OR: [{ statement: { contains: needle } }, { topic: { contains: needle } }] }
        : where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * 20,
      take: 20,
      select: SELECT,
    });
    return fmt(rows);
  }

  listByStatus(status?: string): Promise<readonly object[]> {
    return this.prisma.libraryProblem.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: "asc" },
      take: 200,
    });
  }

  async markReviewed(
    id: string,
    to: "approved" | "rejected",
    adminId: string,
  ): Promise<"ok" | "missing" | "reviewed"> {
    const r = await this.prisma.libraryProblem.updateMany({
      where: { id, status: "pending" }, // faqat ko'rilmagan; ko'rib chiqilgan qayta o'zgarmaydi
      data: { status: to, reviewedBy: adminId },
    });
    if (r.count === 1) return "ok";
    return (await this.prisma.libraryProblem.findUnique({ where: { id } }))
      ? "reviewed"
      : "missing";
  }
}
