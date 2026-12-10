/**
 * [workstream P] Pro plan paid with Telegram Stars (decision 7 / 7b).
 *
 * Bot API facts this module relies on (verified against core.telegram.org/bots/api, Bot API 10.2):
 *  - createInvoiceLink: currency "XTR", provider_token "" (empty), prices has exactly ONE item, subscription_period
 *    must be 2592000 (30 days), payload 1-128 bytes.
 *  - pre_checkout_query MUST be answered with answerPreCheckoutQuery within 10 seconds.
 *  - message.successful_payment: currency, total_amount, invoice_payload, telegram_payment_charge_id,
 *    subscription_expiration_date (recurring only), is_recurring, is_first_recurring.
 *  - Update.subscription = BotSubscriptionUpdated {user, invoice_payload, state: canceled | active | failed}.
 *    There is NO charge id in it: a subscription is matched by its invoice payload (renewals reuse it).
 *  - message.refunded_payment: currency, total_amount, invoice_payload, telegram_payment_charge_id.
 *  - refundStarPayment(user_id, telegram_payment_charge_id); editUserStarSubscription(user_id, charge id, is_canceled).
 *
 * Everything here talks to Telegram through the injected `tg` function, so tests use fakes (NO real money, ever).
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { logger } from "../common/logger";
import { profileFields } from "../auth/domain/telegram-profile";
import { PRO_INTENT_LIMITS, PRO_WEEKLY_SOLVE_CAP, TZ_OFFSET_MS, type Plan } from "./domain/quota";

export const PRO_PRICE_STARS = 400;
export const PRO_CURRENCY = "XTR";
export const PRO_PERIOD_SECONDS = 2_592_000; // the only value Telegram accepts
export const PRO_PERIOD_MS = PRO_PERIOD_SECONDS * 1000;
export const PRO_PAYLOAD_PREFIX = "pro1";
const MAX_EXPIRY_AHEAD_MS = 45 * 24 * 3_600_000; // a subscription_expiration_date further away than this is not believed

type Db = Prisma.TransactionClient;

// ───────────── pure helpers ─────────────

/** First 3 + last 3 chars only: a charge id never reaches logs or admin chats in full. */
export function maskCharge(id: unknown): string {
  const s = typeof id === "string" ? id : "";
  return s.length <= 8 ? "***" : `${s.slice(0, 3)}…${s.slice(-3)}`;
}

const sign = (secret: string, msg: string) =>
  createHmac("sha256", secret).update(msg).digest("hex").slice(0, 16);

/** `pro1.<userId>.<nonce>.<hmac>` (75 bytes, limit 128). Empty secret => throws (fail-closed: no invoice without a signing key). */
export function makePayload(
  userId: string,
  secret: string,
  nonce: string = randomBytes(8).toString("hex"),
): string {
  if (!secret) throw new Error("pro_secret_missing");
  return `${PRO_PAYLOAD_PREFIX}.${userId}.${nonce}.${sign(secret, `${userId}.${nonce}`)}`;
}

export function parsePayload(
  payload: unknown,
  secret: string,
): { userId: string; nonce: string } | null {
  if (typeof payload !== "string" || !secret || payload.length > 128) return null;
  const p = payload.split(".");
  if (p.length !== 4 || p[0] !== PRO_PAYLOAD_PREFIX) return null;
  const [, userId, nonce, sig] = p;
  if (
    !/^[0-9a-f-]{36}$/.test(userId) ||
    !/^[0-9a-f]{16}$/.test(nonce) ||
    !/^[0-9a-f]{16}$/.test(sig)
  )
    return null;
  const want = Buffer.from(sign(secret, `${userId}.${nonce}`));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? { userId, nonce } : null;
}

export type PaymentCheck =
  { ok: true } | { ok: false; reason: "currency" | "amount" | "payload" | "user" };

/** Server-side validation shared by pre_checkout and successful_payment: currency XTR, amount == 400, signed payload of THIS user. */
export function validateStarsPayment(
  p: { currency: unknown; totalAmount: unknown; invoicePayload: unknown },
  userId: string,
  secret: string,
): PaymentCheck {
  if (p.currency !== PRO_CURRENCY) return { ok: false, reason: "currency" };
  if (p.totalAmount !== PRO_PRICE_STARS) return { ok: false, reason: "amount" };
  const parsed = parsePayload(p.invoicePayload, secret);
  if (!parsed) return { ok: false, reason: "payload" };
  if (parsed.userId !== userId) return { ok: false, reason: "user" };
  return { ok: true };
}

/** Expiry in ms from `subscription_expiration_date` (unix seconds). Missing / past / absurdly far => now + 30 days. */
export function computeExpiry(sdate: unknown, now: Date): { expiresAt: number; trusted: boolean } {
  const ms = typeof sdate === "number" && Number.isFinite(sdate) ? sdate * 1000 : NaN;
  if (Number.isFinite(ms) && ms > now.getTime() && ms <= now.getTime() + MAX_EXPIRY_AHEAD_MS)
    return { expiresAt: ms, trusted: true };
  return { expiresAt: now.getTime() + PRO_PERIOD_MS, trusted: false };
}

export const isProStatus = (status: string) => status === "active" || status === "cancelled";

/** Effective plan of a user: Pro while an active|cancelled subscription has not expired. */
export async function proPlanOf(db: Db, userId: string, now: Date): Promise<Plan> {
  const n = await db.aiSubscription.count({
    where: { userId, status: { in: ["active", "cancelled"] }, expiresAt: { gt: now } },
  });
  return n > 0 ? "pro" : "free";
}

const fmtDate = (d: Date) => {
  const l = new Date(d.getTime() + TZ_OFFSET_MS);
  return `${String(l.getUTCDate()).padStart(2, "0")}.${String(l.getUTCMonth() + 1).padStart(2, "0")}.${l.getUTCFullYear()}`;
};

// ───────────── user-facing texts (Uzbek) ─────────────

export const PRO_TEXT = {
  benefits: () =>
    `⭐ <b>Pro</b> — ${PRO_PRICE_STARS} Stars / oy\n\n` +
    `• Kuniga <b>${PRO_INTENT_LIMITS.solve}</b> ta masala yechimi (haftasiga ${PRO_WEEKLY_SOLVE_CAP} tagacha)\n` +
    `• Kuniga <b>${PRO_INTENT_LIMITS.explain}</b> ta tushuntirish\n` +
    `• Kuniga <b>${PRO_INTENT_LIMITS.create}</b> ta hujjat yaratish\n` +
    `• 📚 Batafsil yechim — cheklovsiz\n` +
    `• Navbatda birinchi turasiz\n\n` +
    `Obuna har 30 kunda avtomatik yangilanadi. Istalgan payt Telegram sozlamalaridan bekor qilishingiz mumkin.`,
  button: `⭐ ${PRO_PRICE_STARS} Stars — Pro'ni olish`,
  active: (until: Date, cancelled: boolean) =>
    `⭐ <b>Pro faol.</b> Amal qilish muddati: <b>${fmtDate(until)}</b> gacha.\n` +
    (cancelled
      ? "Avtomatik yangilanish o'chirilgan: muddat tugagach Pro to'xtaydi."
      : "Obuna muddat tugaganda avtomatik yangilanadi."),
  noLink: "Hozir to'lov havolasini yaratib bo'lmadi. Birozdan keyin /pro ni qayta bosing.",
  thanks: (until: Date) =>
    `🎉 <b>Rahmat! Pro faollashtirildi.</b>\nAmal qilish muddati: <b>${fmtDate(until)}</b> gacha.\nEndi kuniga ${PRO_INTENT_LIMITS.solve} ta yechim, ${PRO_INTENT_LIMITS.explain} ta tushuntirish va ${PRO_INTENT_LIMITS.create} ta hujjat sizniki.`,
  renewed: (until: Date) => `✅ Pro yangilandi: <b>${fmtDate(until)}</b> gacha. Rahmat!`,
  refunded: "↩️ To'lovingiz qaytarildi, Pro o'chirildi. Savollar bo'lsa, yozing.",
  rejected:
    "To'lov qabul qilindi, lekin tekshiruvdan o'tmadi. Administrator ko'rib chiqadi va siz bilan bog'lanadi.",
  checkoutBad: "To'lov ma'lumotlari noto'g'ri. /pro orqali qayta urinib ko'ring.",
  checkoutActive: "Pro allaqachon faol. Qayta to'lash shart emas.",
  checkoutBusy: "Hozir to'lovni qabul qila olmadik. Birozdan keyin qayta urinib ko'ring.",
  unknown: "Noma'lum tugma",
};

// ───────────── service ─────────────

export type ProTg = (
  method: string,
  body: Record<string, unknown>,
) => Promise<{ ok: boolean; description?: string; result?: unknown }>;

export interface ProDeps {
  tg: ProTg;
  /** Admin alert (ROOT_TELEGRAM_IDS). Never receives a full charge id. */
  alert: (text: string) => Promise<void>;
  /** Payload signing key; empty => no invoices (fail-closed). Default: PRO_PAYLOAD_SECRET, else BOT_TOKEN. */
  secret?: () => string;
}

export interface StarsFrom {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
}

export interface StarsPayment {
  from: StarsFrom;
  chatId: number;
  currency: string;
  totalAmount: number;
  invoicePayload: string;
  chargeId: string;
  subscriptionExpirationDate?: number;
  isRecurring?: boolean;
  isFirstRecurring?: boolean;
}

export type PaymentOutcome =
  | { kind: "granted" | "renewed"; expiresAt: Date }
  | { kind: "replay" }
  | { kind: "rejected"; reason: string };

const defaultSecret = () => process.env.PRO_PAYLOAD_SECRET || process.env.BOT_TOKEN || "";
const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";

export class AiProService {
  private lastExpireAt = 0;
  constructor(
    private readonly prisma: PrismaService,
    private readonly deps: ProDeps,
  ) {}

  private secret(): string {
    return (this.deps.secret ?? defaultSecret)();
  }

  planOf(userId: string, now = new Date()): Promise<Plan> {
    return proPlanOf(this.prisma, userId, now);
  }

  private async say(chatId: number, text: string, markup?: unknown): Promise<void> {
    try {
      await this.deps.tg("sendMessage", {
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        ...(markup ? { reply_markup: markup } : {}),
      });
    } catch (e) {
      logger.warn("pro_send_failed", { message: (e as Error).name });
    }
  }

  private async alertAdmins(text: string): Promise<void> {
    try {
      await this.deps.alert(text);
    } catch (e) {
      logger.warn("pro_alert_failed", { message: (e as Error).name });
    }
  }

  private upsertUser(from: StarsFrom) {
    return this.prisma.user.upsert({
      where: { telegramId: String(from.id) },
      create: { telegramId: String(from.id), ...profileFields(from), language: "uz" },
      update: {},
    });
  }

  // ── /pro and "pro:open" ──

  /** Shows the benefits + an invoice link, or the current status when Pro is already on. Never throws. */
  async openPro(from: StarsFrom, chatId: number, now = new Date()): Promise<void> {
    try {
      const user = await this.upsertUser(from);
      if (user.isBlocked) return;
      const sub = await this.prisma.aiSubscription.findFirst({
        where: { userId: user.id, status: { in: ["active", "cancelled"] }, expiresAt: { gt: now } },
        orderBy: { expiresAt: "desc" },
      });
      if (sub) {
        await this.say(chatId, PRO_TEXT.active(sub.expiresAt, sub.status === "cancelled"));
        return;
      }
      let link: string | null = null;
      try {
        const r = await this.deps.tg("createInvoiceLink", {
          title: "Pro — 1 oy",
          description: `Kengaytirilgan limitlar va navbatda birinchi o'rin. ${PRO_PRICE_STARS} Stars / 30 kun.`,
          payload: makePayload(user.id, this.secret()),
          provider_token: "",
          currency: PRO_CURRENCY,
          prices: [{ label: "Pro (30 kun)", amount: PRO_PRICE_STARS }],
          subscription_period: PRO_PERIOD_SECONDS,
        });
        if (r.ok && typeof r.result === "string" && r.result.startsWith("https://"))
          link = r.result;
        else
          logger.warn("pro_invoice_failed", {
            description: String(r.description ?? "").slice(0, 120),
          });
      } catch (e) {
        logger.warn("pro_invoice_error", { message: (e as Error).message });
      }
      if (!link) {
        await this.say(chatId, PRO_TEXT.noLink);
        return;
      }
      await this.say(chatId, PRO_TEXT.benefits(), {
        inline_keyboard: [[{ text: PRO_TEXT.button, url: link }]],
      });
    } catch (e) {
      logger.warn("pro_open_failed", { message: (e as Error).message });
    }
  }

  /** `pro:open` button. Anything else with the `pro:` prefix is unknown. */
  async handleCallback(cb: {
    from: StarsFrom;
    data: string;
    chatId?: number;
  }): Promise<{ toast?: string }> {
    if (cb.data !== "pro:open") return { toast: PRO_TEXT.unknown };
    await this.openPro(cb.from, Number(cb.chatId ?? cb.from.id));
    return {};
  }

  // ── pre_checkout_query (answer within 10 s; never throws) ──

  async preCheckout(
    q: { from: { id: number }; currency: string; totalAmount: number; invoicePayload: string },
    now = new Date(),
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      const user = await this.prisma.user.findUnique({ where: { telegramId: String(q.from.id) } });
      if (!user || user.isBlocked) return { ok: false, error: PRO_TEXT.checkoutBad };
      const v = validateStarsPayment(q, user.id, this.secret());
      if (!v.ok) {
        logger.warn("pro_precheckout_rejected", { reason: v.reason });
        return { ok: false, error: PRO_TEXT.checkoutBad };
      }
      const live = await this.prisma.aiSubscription.count({
        where: { userId: user.id, status: "active", expiresAt: { gt: now } },
      });
      if (live > 0) return { ok: false, error: PRO_TEXT.checkoutActive }; // a second auto-renewing subscription would double-charge
      return { ok: true };
    } catch (e) {
      logger.warn("pro_precheckout_error", { message: (e as Error).message });
      return { ok: false, error: PRO_TEXT.checkoutBusy };
    }
  }

  // ── successful_payment (first payment and recurring renewals) ──

  async handleSuccessfulPayment(p: StarsPayment, now = new Date()): Promise<PaymentOutcome> {
    const mask = maskCharge(p.chargeId);
    if (typeof p.chargeId !== "string" || !p.chargeId) {
      logger.error("pro_payment_no_charge", {});
      await this.alertAdmins(
        `🚨 Pro: successful_payment charge id'siz keldi (user ${p.from.id}). Qo'lda tekshiring.`,
      );
      return { kind: "rejected", reason: "no_charge" };
    }
    let user;
    let outcome: PaymentOutcome | null = null;
    let newSub = false;
    try {
      user = await this.upsertUser(p.from);
      const u = user;
      const v = validateStarsPayment(p, u.id, this.secret());
      outcome = await this.prisma.$transaction(async (tx): Promise<PaymentOutcome> => {
        if (
          await tx.aiPayment.findUnique({ where: { chargeId: p.chargeId }, select: { id: true } })
        )
          return { kind: "replay" };
        const base = {
          userId: u.id,
          chargeId: p.chargeId,
          starsAmount: Math.max(0, Math.floor(Number(p.totalAmount) || 0)),
          currency: String(p.currency).slice(0, 8),
          isRecurring: p.isRecurring === true,
          isFirstRecurring: p.isFirstRecurring === true,
          invoicePayload: String(p.invoicePayload).slice(0, 200),
        };
        if (!v.ok) {
          await tx.aiPayment.create({ data: { ...base, status: "rejected" } });
          return { kind: "rejected", reason: v.reason };
        }
        const { expiresAt, trusted } = computeExpiry(p.subscriptionExpirationDate, now);
        if (!trusted)
          logger.warn("pro_expiry_untrusted", { hasDate: p.subscriptionExpirationDate != null });
        const existing = await tx.aiSubscription.findFirst({
          where: { userId: u.id, invoicePayload: p.invoicePayload },
        });
        let sub;
        if (existing) {
          const next = new Date(Math.max(existing.expiresAt.getTime(), expiresAt));
          sub = await tx.aiSubscription.update({
            where: { id: existing.id },
            data: {
              expiresAt: next,
              status: "active",
              lastChargeId: p.chargeId,
              isRecurring: existing.isRecurring || p.isRecurring === true,
            },
          });
        } else {
          newSub = true;
          sub = await tx.aiSubscription.create({
            data: {
              userId: u.id,
              plan: "pro",
              status: "active",
              startsAt: now,
              expiresAt: new Date(expiresAt),
              isRecurring: p.isRecurring === true,
              chargeId: p.chargeId,
              lastChargeId: p.chargeId,
              starsAmount: base.starsAmount,
              invoicePayload: p.invoicePayload,
            },
          });
        }
        await tx.aiPayment.create({ data: { ...base, subscriptionId: sub.id, status: "paid" } });
        return { kind: newSub ? "granted" : "renewed", expiresAt: sub.expiresAt };
      });
    } catch (e) {
      if (isUniqueViolation(e)) return { kind: "replay" }; // lost a race with the same charge id: still a no-op
      logger.error("pro_payment_failed", { charge: mask, message: (e as Error).message });
      await this.alertAdmins(
        `🚨 Pro: to'lovni yozishda xato (charge ${mask}, user ${p.from.id}). Qo'lda tekshiring.`,
      );
      return { kind: "rejected", reason: "internal_error" };
    }
    if (outcome.kind === "replay") {
      logger.info("pro_payment_replay", { charge: mask });
    } else if (outcome.kind === "rejected") {
      logger.error("pro_payment_rejected", {
        charge: mask,
        reason: outcome.reason,
        amount: p.totalAmount,
        currency: p.currency,
      });
      await this.alertAdmins(
        `🚨 Pro: to'lov tekshiruvdan o'tmadi (${outcome.reason}). charge ${mask}, ${p.totalAmount} ${p.currency}, user ${p.from.id}. Pro BERILMADI, qaytarish kerak bo'lishi mumkin.`,
      );
      await this.say(p.chatId, PRO_TEXT.rejected);
    } else if (outcome.kind === "granted") {
      logger.info("pro_granted", { charge: mask });
      await this.say(p.chatId, PRO_TEXT.thanks(outcome.expiresAt));
      await this.alertAdmins(
        `⭐ Yangi Pro obuna: user ${p.from.id}, ${p.totalAmount} Stars, ${fmtDate(outcome.expiresAt)} gacha (charge ${mask}).`,
      );
    } else {
      logger.info("pro_renewed", { charge: mask });
      await this.say(p.chatId, PRO_TEXT.renewed(outcome.expiresAt));
    }
    return outcome;
  }

  // ── refunded_payment (refunds / chargebacks revoke Pro) ──

  /** Marks the payment refunded and revokes the subscription it belongs to. Idempotent. Returns whether anything changed. */
  private async revokeByCharge(
    chargeId: string,
    now: Date,
  ): Promise<{ changed: boolean; telegramId?: string }> {
    return this.prisma.$transaction(async (tx) => {
      const pay = await tx.aiPayment.findUnique({ where: { chargeId } });
      if (!pay) return { changed: false };
      const user = await tx.user.findUnique({
        where: { id: pay.userId },
        select: { telegramId: true },
      });
      let changed = false;
      if (pay.status !== "refunded") {
        await tx.aiPayment.update({
          where: { id: pay.id },
          data: { status: "refunded", refundedAt: now },
        });
        changed = true;
      }
      if (pay.subscriptionId) {
        const sub = await tx.aiSubscription.findUnique({ where: { id: pay.subscriptionId } });
        if (sub && sub.status !== "refunded") {
          await tx.aiSubscription.update({
            where: { id: sub.id },
            data: {
              status: "refunded",
              expiresAt: sub.expiresAt.getTime() > now.getTime() ? now : sub.expiresAt,
            },
          });
          changed = true;
        }
      }
      return { changed, telegramId: user?.telegramId };
    });
  }

  async handleRefunded(
    r: { from?: StarsFrom; chatId?: number; chargeId: string },
    now = new Date(),
  ): Promise<{ revoked: boolean }> {
    try {
      const res = await this.revokeByCharge(r.chargeId, now);
      logger.info("pro_refund_seen", { charge: maskCharge(r.chargeId), changed: res.changed });
      if (res.changed) {
        await this.alertAdmins(
          `↩️ Pro to'lovi qaytarildi (charge ${maskCharge(r.chargeId)}): Pro o'chirildi.`,
        );
        if (r.chatId) await this.say(r.chatId, PRO_TEXT.refunded);
      }
      return { revoked: res.changed };
    } catch (e) {
      logger.error("pro_refund_failed", { message: (e as Error).message });
      return { revoked: false };
    }
  }

  // ── Update.subscription (BotSubscriptionUpdated) ──

  /** canceled -> cancelled (valid until expires_at); active -> active again (if still in period); failed -> cancelled (access until expires_at). */
  async handleSubscriptionUpdate(
    u: { from: { id: number }; invoicePayload: string; state: string },
    now = new Date(),
  ): Promise<{ applied: boolean }> {
    try {
      const user = await this.prisma.user.findUnique({ where: { telegramId: String(u.from.id) } });
      if (!user) return { applied: false };
      const sub = await this.prisma.aiSubscription.findFirst({
        where: { userId: user.id, invoicePayload: String(u.invoicePayload) },
      });
      if (!sub || sub.status === "refunded") return { applied: false }; // somebody else's / unknown payload: ignored
      let status: string | null = null;
      if (u.state === "canceled" || u.state === "failed")
        status = sub.expiresAt.getTime() > now.getTime() ? "cancelled" : "expired";
      else if (u.state === "active")
        status = sub.expiresAt.getTime() > now.getTime() ? "active" : "expired";
      if (!status) return { applied: false };
      if (u.state === "failed")
        logger.warn("pro_renewal_failed", { subscription: sub.id.slice(0, 8) });
      await this.prisma.aiSubscription.update({ where: { id: sub.id }, data: { status } });
      return { applied: true };
    } catch (e) {
      logger.warn("pro_subscription_update_failed", { message: (e as Error).message });
      return { applied: false };
    }
  }

  /** Cosmetic: marks lapsed subscriptions `expired` (the plan check already uses expires_at). Throttled to every 10 minutes. */
  async expireDue(now = new Date(), force = false): Promise<number> {
    if (!force && now.getTime() - this.lastExpireAt < 10 * 60_000) return 0;
    this.lastExpireAt = now.getTime();
    const r = await this.prisma.aiSubscription.updateMany({
      where: { status: { in: ["active", "cancelled"] }, expiresAt: { lte: now } },
      data: { status: "expired" },
    });
    return r.count;
  }

  // ── admin refund (explicit confirm; real money moves only when the owner runs it) ──

  async adminRefund(
    chargeId: string,
    o: { confirm?: boolean },
    now = new Date(),
  ): Promise<{ ok: boolean; error?: string }> {
    if (o.confirm !== true) return { ok: false, error: "confirm_required" };
    const pay =
      typeof chargeId === "string" && chargeId
        ? await this.prisma.aiPayment.findUnique({ where: { chargeId } })
        : null;
    if (!pay) return { ok: false, error: "payment_not_found" };
    if (pay.status !== "paid") return { ok: false, error: `payment_${pay.status}` };
    const user = await this.prisma.user.findUnique({
      where: { id: pay.userId },
      select: { telegramId: true },
    });
    if (!user) return { ok: false, error: "user_not_found" };
    const r = await this.deps.tg("refundStarPayment", {
      user_id: Number(user.telegramId),
      telegram_payment_charge_id: chargeId,
    });
    if (!r.ok) {
      logger.warn("pro_admin_refund_failed", {
        charge: maskCharge(chargeId),
        description: String(r.description ?? "").slice(0, 120),
      });
      return { ok: false, error: "telegram_refused" };
    }
    await this.revokeByCharge(chargeId, now);
    const sub = pay.subscriptionId
      ? await this.prisma.aiSubscription.findUnique({ where: { id: pay.subscriptionId } })
      : null;
    if (sub?.isRecurring) {
      // stop future renewals too (best effort: Telegram may refuse when the period already ended)
      await this.deps
        .tg("editUserStarSubscription", {
          user_id: Number(user.telegramId),
          telegram_payment_charge_id: sub.chargeId,
          is_canceled: true,
        })
        .catch(() => undefined);
    }
    logger.info("pro_admin_refund_done", { charge: maskCharge(chargeId) });
    return { ok: true };
  }
}
