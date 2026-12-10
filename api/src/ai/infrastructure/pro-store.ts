import type { Prisma } from "@prisma/client";
import type { PrismaService } from "../../prisma/prisma.service";
import type { ProPayment, ProStore, ProSubscription, ProUser } from "../application/pro";

/** Prisma implementation of the Pro store; `db` is the root or the transaction client. */
export class PrismaProStore implements ProStore {
  constructor(
    private readonly db: Prisma.TransactionClient,
    private readonly root?: PrismaService,
  ) {}

  transaction<T>(fn: (tx: ProStore) => Promise<T>): Promise<T> {
    if (!this.root) throw new Error("pro_store_no_root");
    return this.root.$transaction((tx) => fn(new PrismaProStore(tx, this.root)));
  }

  async paymentIdOf(chargeId: string): Promise<{ id: string } | null> {
    return this.db.aiPayment.findUnique({ where: { chargeId }, select: { id: true } });
  }

  async createPayment(data: Record<string, unknown>): Promise<void> {
    await this.db.aiPayment.create({ data: data as never });
  }

  async updatePayment(id: string, data: Record<string, unknown>): Promise<void> {
    await this.db.aiPayment.update({ where: { id }, data: data as never });
  }

  async subscriptionByUserPayload(
    userId: string,
    invoicePayload: string,
  ): Promise<ProSubscription | null> {
    return this.db.aiSubscription.findFirst({ where: { userId, invoicePayload } });
  }

  async updateSubscription(
    id: string,
    data: Record<string, unknown>,
  ): Promise<{ id: string; expiresAt: Date }> {
    return this.db.aiSubscription.update({ where: { id }, data: data as never });
  }

  async createSubscription(
    data: Record<string, unknown>,
  ): Promise<{ id: string; expiresAt: Date }> {
    return this.db.aiSubscription.create({ data: data as never });
  }

  async userUpsert(telegramId: string, create: Record<string, unknown>): Promise<ProUser> {
    return this.db.user.upsert({
      where: { telegramId },
      create: create as never,
      update: {},
    });
  }

  async userByTelegram(telegramId: string): Promise<ProUser | null> {
    return this.db.user.findUnique({ where: { telegramId } });
  }

  async userTelegramOf(userId: string): Promise<{ telegramId: string } | null> {
    return this.db.user.findUnique({ where: { id: userId }, select: { telegramId: true } });
  }

  async liveSubscription(userId: string, now: Date): Promise<ProSubscription | null> {
    return this.db.aiSubscription.findFirst({
      where: { userId, status: { in: ["active", "cancelled"] }, expiresAt: { gt: now } },
      orderBy: { expiresAt: "desc" },
    });
  }

  async activeCount(userId: string, now: Date): Promise<number> {
    return this.db.aiSubscription.count({
      where: { userId, status: "active", expiresAt: { gt: now } },
    });
  }

  async planCount(userId: string, now: Date): Promise<number> {
    return this.db.aiSubscription.count({
      where: { userId, status: { in: ["active", "cancelled"] }, expiresAt: { gt: now } },
    });
  }

  async subscriptionByPayload(
    userId: string,
    invoicePayload: string,
  ): Promise<ProSubscription | null> {
    return this.db.aiSubscription.findFirst({ where: { userId, invoicePayload } });
  }

  async subscriptionById(id: string): Promise<ProSubscription | null> {
    return this.db.aiSubscription.findUnique({ where: { id } });
  }

  async setSubscriptionStatus(id: string, status: string): Promise<void> {
    await this.db.aiSubscription.update({ where: { id }, data: { status } });
  }

  async expireDue(now: Date): Promise<number> {
    const r = await this.db.aiSubscription.updateMany({
      where: { status: { in: ["active", "cancelled"] }, expiresAt: { lte: now } },
      data: { status: "expired" },
    });
    return r.count;
  }

  async paymentByCharge(chargeId: string): Promise<ProPayment | null> {
    return this.db.aiPayment.findUnique({ where: { chargeId } });
  }
}
