import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  CertificateAttemptRow,
  CertificateRow,
  CertificatesRepository,
} from "../application/certificates.repository";

/** Prisma adapter of the certificates port. Returns Prisma rows as they are; select and include stay as before. */
@Injectable()
export class PrismaCertificatesRepository implements CertificatesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async codeExists(code: string): Promise<boolean> {
    return !!(await this.prisma.certificate.findUnique({ where: { code } }));
  }

  findActiveByAttempt(attemptId: string): Promise<CertificateRow | null> {
    return this.prisma.certificate.findFirst({ where: { attemptId, isDeleted: false } });
  }

  create(input: {
    userId: string;
    attemptId: string | null;
    code: string;
    title: string;
  }): Promise<CertificateRow> {
    return this.prisma.certificate.create({
      data: {
        userId: input.userId,
        attemptId: input.attemptId,
        code: input.code,
        title: input.title,
      },
    });
  }

  setStorageKey(id: string, storageKey: string): Promise<CertificateRow> {
    return this.prisma.certificate.update({ where: { id }, data: { storageKey } });
  }

  listMineWithHolder(userId: string) {
    return this.prisma.certificate.findMany({
      where: { userId, isDeleted: false },
      orderBy: { issuedAt: "desc" },
      include: { user: { select: { fullName: true } } },
    });
  }

  findActiveById(id: string): Promise<CertificateRow | null> {
    return this.prisma.certificate.findFirst({ where: { id, isDeleted: false } });
  }

  findActiveByCodeWithHolder(code: string) {
    return this.prisma.certificate.findFirst({
      where: { code, isDeleted: false },
      include: { user: { select: { fullName: true } } },
    });
  }

  findActiveByCode(code: string): Promise<CertificateRow | null> {
    return this.prisma.certificate.findFirst({ where: { code, isDeleted: false } });
  }

  findUserById(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId } });
  }

  findAttemptForIssue(attemptId: string): Promise<CertificateAttemptRow | null> {
    return this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: { test: { include: { translations: true } } },
    });
  }

  findScoresByIds(ids: string[]) {
    return this.prisma.attempt.findMany({
      where: { id: { in: ids } },
      select: { id: true, percentage: true },
    });
  }

  findAttemptPercentage(attemptId: string) {
    return this.prisma.attempt.findUnique({
      where: { id: attemptId },
      select: { percentage: true },
    });
  }
}
