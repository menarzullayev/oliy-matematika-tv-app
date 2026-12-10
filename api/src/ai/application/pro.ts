/** Persistence of the Pro subscription rules: users, subscriptions and payments. Prisma adapter: infrastructure/pro-store.ts. */
export interface ProUser {
  id: string;
  telegramId: string;
  isBlocked: boolean;
}

export interface ProSubscription {
  id: string;
  status: string;
  expiresAt: Date;
  isRecurring: boolean;
  chargeId?: string | null;
}

export interface ProPayment {
  id: string;
  status: string;
  userId: string;
  subscriptionId: string | null;
}

/** Fields written when a user is created on contact (profileFields plus the language). */
export interface ProUserCreate {
  telegramId: string;
  language: string;
  fullName: string;
  lastName?: string | null;
  username?: string | null;
  tgLanguage?: string | null;
  allowsWritePm?: boolean;
  photoUrl?: string | null;
}

export interface ProPaymentCreate {
  userId: string;
  chargeId: string;
  starsAmount: number;
  currency: string;
  isRecurring: boolean;
  isFirstRecurring: boolean;
  invoicePayload: string;
  status: "rejected" | "paid";
  subscriptionId?: string;
}

export interface ProPaymentUpdate {
  status: "refunded";
  refundedAt: Date;
}

export interface ProSubscriptionCreate {
  userId: string;
  plan: "pro";
  status: "active";
  startsAt: Date;
  expiresAt: Date;
  isRecurring: boolean;
  chargeId: string;
  lastChargeId: string;
  starsAmount: number;
  invoicePayload: string;
}

export interface ProSubscriptionUpdate {
  status?: string;
  expiresAt?: Date;
  lastChargeId?: string;
  isRecurring?: boolean;
}

export interface ProStore {
  userUpsert(create: ProUserCreate): Promise<ProUser>;
  userByTelegram(telegramId: string): Promise<ProUser | null>;
  userTelegramOf(userId: string): Promise<{ telegramId: string } | null>;
  /** Pro-giving subscriptions (active or cancelled, not expired), the latest-expiring first. */
  liveSubscription(userId: string, now: Date): Promise<ProSubscription | null>;
  /** Count of active (auto-renewing) subscriptions that have not expired. */
  activeCount(userId: string, now: Date): Promise<number>;
  /** Count of Pro-giving subscriptions (active or cancelled, not expired). */
  planCount(userId: string, now: Date): Promise<number>;
  subscriptionByPayload(userId: string, invoicePayload: string): Promise<ProSubscription | null>;
  subscriptionById(id: string): Promise<ProSubscription | null>;
  setSubscriptionStatus(id: string, status: string): Promise<void>;
  /** Marks lapsed subscriptions expired; returns how many changed. */
  expireDue(now: Date): Promise<number>;
  paymentByCharge(chargeId: string): Promise<ProPayment | null>;
  /** Runs fn in one database transaction; `tx` is bound to it. */
  transaction<T>(fn: (tx: ProStore) => Promise<T>): Promise<T>;
  paymentIdOf(chargeId: string): Promise<{ id: string } | null>;
  createPayment(data: ProPaymentCreate): Promise<void>;
  updatePayment(id: string, data: ProPaymentUpdate): Promise<void>;
  subscriptionByUserPayload(
    userId: string,
    invoicePayload: string,
  ): Promise<ProSubscription | null>;
  updateSubscription(
    id: string,
    data: ProSubscriptionUpdate,
  ): Promise<{ id: string; expiresAt: Date }>;
  createSubscription(data: ProSubscriptionCreate): Promise<{ id: string; expiresAt: Date }>;
}

/** The Pro plan of a user: Pro while an active or cancelled subscription has not expired. */
export async function proPlanWith(
  store: ProStore,
  userId: string,
  now: Date,
): Promise<"pro" | "free"> {
  const n = await store.planCount(userId, now);
  return n > 0 ? "pro" : "free";
}
