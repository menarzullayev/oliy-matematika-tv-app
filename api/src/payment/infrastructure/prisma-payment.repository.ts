import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type {
  PaymentRepository,
  RequestCreate,
  RequestRow,
  RequestWithUser,
  SettingsInput,
  SettingsRow,
  SubRow,
} from "../application/payment.repository";

/** Prisma adapter of the payment port. Same queries as the service issued before the split. */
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

  flipPending(
    id: string,
    data: { status: string; note: string | null; reviewedBy: string; reviewedAt: Date },
  ): Promise<{ count: number }> {
    return this.prisma.paymentRequest.updateMany({
      where: { id, status: "pending" },
      data,
    });
  }

  findUser(id: string): Promise<{ id: string; isPremium: boolean } | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async markPremium(userId: string): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { isPremium: true } });
  }

  async clearPremium(userId: string): Promise<number> {
    const res = await this.prisma.user.updateMany({
      where: { id: userId, isPremium: true },
      data: { isPremium: false },
    });
    return res.count;
  }

  findActiveSub(userId: string, now: Date): Promise<SubRow | null> {
    return this.prisma.subscription.findFirst({
      where: { userId, status: "active", expiresAt: { gt: now } },
      orderBy: { expiresAt: "desc" },
    });
  }

  createSub(data: {
    userId: string;
    tier: string;
    startedAt: Date;
    expiresAt: Date | null;
    status: string;
  }): Promise<SubRow> {
    return this.prisma.subscription.create({ data });
  }

  updateSub(
    id: string,
    data: { tier?: string; expiresAt?: Date | null; status?: string },
  ): Promise<SubRow> {
    return this.prisma.subscription.update({ where: { id }, data });
  }

  expiringSubs(now: Date): Promise<{ id: string; userId: string }[]> {
    return this.prisma.subscription.findMany({
      where: { status: "active", expiresAt: { not: null, lt: now } },
      select: { id: true, userId: true },
    });
  }

  async expireSubs(ids: string[]): Promise<void> {
    await this.prisma.subscription.updateMany({
      where: { id: { in: ids } },
      data: { status: "expired" },
    });
  }

  countStillActive(userId: string, now: Date): Promise<number> {
    return this.prisma.subscription.count({
      where: { userId, status: "active", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    });
  }
}
