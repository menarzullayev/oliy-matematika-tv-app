/** Payment persistence port (Y1-1b, 0008.123). Implemented by PrismaPaymentRepository; bound in payment.module.ts. */
export const PAYMENT_REPOSITORY = Symbol("PAYMENT_REPOSITORY");

export interface SettingsRow {
  id: string;
  cardNumber: string;
  cardHolder: string;
  instructions: string;
  priceStandart: number;
  pricePro: number;
  updatedAt: Date;
}

export interface SettingsInput {
  id: string;
  cardNumber?: string;
  cardHolder?: string;
  instructions?: string;
  priceStandart?: number;
  pricePro?: number;
}

export interface RequestRow {
  id: string;
  userId: string;
  tier: string;
  amount: number;
  method: string;
  status: string;
  note: string | null;
  planCode: string | null;
  promoCode: string | null;
  listPrice: number | null;
  durationDays: number | null;
  receiptStorageKey: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RequestWithUser extends RequestRow {
  user: { id: string; fullName: string | null; username: string | null };
}

export interface RequestCreate {
  userId: string;
  tier: string;
  amount: number;
  method: string;
  status: string;
  planCode?: string | null;
  promoCode?: string | null;
  listPrice?: number | null;
  durationDays?: number | null;
}

export interface SubRow {
  id: string;
  userId: string;
  tier: string;
  startedAt: Date;
  expiresAt: Date | null;
  status: string;
}

export interface PaymentRepository {
  // settings (single row)
  getSettings(): Promise<SettingsRow>;
  upsertSettings(args: {
    create: SettingsInput;
    update: Partial<SettingsInput>;
  }): Promise<SettingsRow>;
  // requests
  listRequests(status?: string): Promise<RequestWithUser[]>;
  findRequest(id: string): Promise<RequestRow | null>;
  createRequest(data: RequestCreate): Promise<RequestRow>;
  setReceiptKey(id: string, key: string): Promise<void>;
  recentRequests(userId: string): Promise<RequestRow[]>;
  /** Atomic status flip: changes only a pending request; count is 1 when it did. */
  flipPending(
    id: string,
    data: { status: string; note: string | null; reviewedBy: string; reviewedAt: Date },
  ): Promise<{ count: number }>;
  // users and subscriptions
  findUser(id: string): Promise<{ id: string; isPremium: boolean } | null>;
  markPremium(userId: string): Promise<void>;
  clearPremium(userId: string): Promise<number>;
  findActiveSub(userId: string, now: Date): Promise<SubRow | null>;
  createSub(data: {
    userId: string;
    tier: string;
    startedAt: Date;
    expiresAt: Date | null;
    status: string;
  }): Promise<SubRow>;
  updateSub(
    id: string,
    data: { tier?: string; expiresAt?: Date | null; status?: string },
  ): Promise<SubRow>;
  expiringSubs(now: Date): Promise<{ id: string; userId: string }[]>;
  expireSubs(ids: string[]): Promise<void>;
  countStillActive(userId: string, now: Date): Promise<number>;
}
