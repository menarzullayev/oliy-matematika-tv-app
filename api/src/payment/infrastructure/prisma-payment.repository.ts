import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import {
  expirePremium,
  grantPremium,
  type PremiumGrant,
} from "../../shared/infrastructure/premium-access";
import type {
  PaymentRepository,
  RequestCreate,
  RequestRow,
  RequestWithUser,
  ReviewWrite,
  SettingsInput,
  SettingsRow,
  SubRow,
} from "../application/payment.repository";

/** Prisma adapter of the payment port. */
@Injectable()
export class PrismaPaymentRepository implements PaymentRepository {
  constructor(private readonly prisma: PrismaService) {}

  getSettings(): Promise<SettingsRow> {
    return this.prisma.paymentSettings.upsert({
      where: { id: "singleton" },
      create: { id: "singleton" },
      update: {},
    });
  }

  upsertSettings(args: {
    create: SettingsInput;
    update: Partial<SettingsInput>;
  }): Promise<SettingsRow> {
    return this.prisma.paymentSettings.upsert({
      where: { id: "singleton" },
      create: args.create,
      update: args.update,
    });
  }

  listRequests(status?: string): Promise<RequestWithUser[]> {
    return this.prisma.paymentRequest.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { user: { select: { id: true, fullName: true, username: true } } },
    });
  }

  findRequest(id: string): Promise<RequestRow | null> {
    return this.prisma.paymentRequest.findUnique({ where: { id } });
  }

  createRequest(data: RequestCreate): Promise<RequestRow> {
    return this.prisma.paymentRequest.create({ data });
  }

  async setReceiptKey(id: string, key: string): Promise<void> {
    await this.prisma.paymentRequest.update({ where: { id }, data: { receiptStorageKey: key } });
  }

  recentRequests(userId: string): Promise<RequestRow[]> {
    return this.prisma.paymentRequest.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  flipPending(id: string, data: ReviewWrite): Promise<{ count: number }> {
    return this.prisma.paymentRequest.updateMany({
      where: { id, status: "pending" },
      data,
    });
  }

  approvePending(
    id: string,
    data: ReviewWrite,
    { userId, ...grant }: PremiumGrant & { userId: string },
  ): Promise<{ id: string; expiresAt: Date } | null> {
    return this.prisma.$transaction(async (tx) => {
      const flipped = await tx.paymentRequest.updateMany({
        where: { id, status: "pending" },
        data,
      });
      return flipped.count === 1 ? grantPremium(tx, userId, grant) : null;
    });
  }

  findUser(id: string): Promise<{ id: string; isPremium: boolean } | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  findActiveSub(userId: string, now: Date): Promise<SubRow | null> {
    return this.prisma.subscription.findFirst({
      where: { userId, status: "active", expiresAt: { gt: now } },
      orderBy: { expiresAt: "desc" },
    });
  }

  async usersToExpire(now: Date): Promise<string[]> {
    const rows = await this.prisma.subscription.findMany({
      where: { status: "active", expiresAt: { not: null, lt: now } },
      select: { userId: true },
      distinct: ["userId"],
    });
    return rows.map((r) => r.userId);
  }

  expireUser(userId: string, now: Date): Promise<{ expired: number; cleared: number }> {
    return this.prisma.$transaction((tx) => expirePremium(tx, userId, now));
  }
}
