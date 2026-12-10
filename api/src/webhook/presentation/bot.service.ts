import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
// grammy and @malakapro/bot-core: the Telegram inbound side (update routing, handlers). See eslint-rules/layers.mjs.
import { Bot } from "grammy";
import { parseAdminIds, registerHandlers, type InlineMarkup } from "@malakapro/bot-core";
import type { Update } from "grammy/types";
import { logger } from "../../common/logger";
import {
  WEBHOOK_AI,
  WEBHOOK_CAPTURE,
  type PreCheckoutResult,
  type WebhookAi,
  type WebhookCapture,
} from "../application/webhook-ai.port";

type HandlerOptions = Parameters<typeof registerHandlers>[1];

/**
 * grammY bot instansi API ichida [MP-009].
 *
 * Ikki rejim (`BOT_MODE`):
 *  — `polling` (DEFAULT, jonli): alohida `bot/` jarayoni `bot.start()` bilan
 *    long-polling qiladi. API bu holatda bot'ni ISHGA TUSHIRMAYDI (webhook endpoint
 *    faqat `WEBHOOK_SECRET` yo'q/mos kelmasa 404 qaytaradi).
 *  — `webhook`: API `POST /webhook/:secret` orqali Telegram update'larини qabul qiladi
 *    va shu yerdagi grammY bot'ga `handleUpdate` bilan uzatadi.
 *
 * Handler'lar `@malakapro/bot-core` da (polling `bot/` bilan YAGONA manba — DEF-030).
 */
@Injectable()
export class BotService implements OnModuleInit {
  private bot: Bot | null = null;
  private initialized = false;
  readonly mode = process.env.BOT_MODE || "polling";

  constructor(
    @Inject(WEBHOOK_CAPTURE) private readonly capture: WebhookCapture,
    @Inject(WEBHOOK_AI) private readonly ai: WebhookAi,
  ) {}

  async onModuleInit(): Promise<void> {
    // Bot'ni faqat webhook rejimida va token mavjud bo'lsa quramiz.
    if (this.mode !== "webhook") {
      logger.info("bot_webhook_skipped", { mode: this.mode });
      return;
    }
    const token = process.env.BOT_TOKEN;
    if (!token) {
      logger.warn("bot_webhook_no_token", {});
      return;
    }
    const webAppUrl = process.env.WEBAPP_URL || "https://example.com";
    const bot = new Bot(token);
    // [workstream F] guest mode + onboarding
    const guest = this.ai.createGuest(
      (method, body) => this.ai.telegramCall(token, method, body),
      () => bot.botInfo?.username || process.env.BOT_USERNAME || "",
    );
    this.ai.setGuestHook((jobId, text) => guest.notifyDone(jobId, text));
    // DEF-030: polling (`bot/`) bilan YAGONA handler manbasi — referral, chuqur havolalar, admin media.
    registerHandlers(bot, {
      webAppUrl,
      adminIds: parseAdminIds(process.env.ROOT_TELEGRAM_IDS),
      onStart: async (from, param) => {
        await this.capture.recordStart(from, String(param ?? ""));
        // [workstream F2] `/start ref_<userId>`: bind the referral (rewards come on the first completed solve)
        const refId = this.ai.parseRefPayload(String(param ?? ""));
        if (refId)
          await this.ai.bindReferral(from.id, refId).catch((e: unknown) =>
            logger.warn("ai_referral_bind_failed", {
              message: String(e instanceof Error ? e.message : e).slice(0, 120),
            }),
          );
      },
      onReaction: (r) =>
        this.ai
          .handleReaction({
            telegramId: String(r.from.id),
            chatId: r.chatId,
            messageId: r.messageId,
            newReaction: r.newReaction,
            oldReaction: r.oldReaction,
          })
          .then(() => {}), // [workstream F2]
      onBotBlocked: (id, blocked) => this.capture.setBlocked(id, blocked),
      // [workstream U] the reply may carry a keyboard ("To'xtatish" / "Pro'ga o'tish")
      onSolve: async (req) => {
        const out: { keyboard?: InlineMarkup; onSent?: (messageId: number) => void } = {};
        const text = await this.ai.handleRequest(req, out);
        return out.keyboard ? { text, keyboard: out.keyboard, onSent: out.onSent } : text;
      },
      onStop: async (r) => {
        await this.ai.handleStopUpdate(r);
      },
      onCallback: (cb) =>
        this.ai.handleCallback(cb) as ReturnType<NonNullable<HandlerOptions["onCallback"]>>,
      onboarding: this.ai.onboarding() as HandlerOptions["onboarding"],
      onGuest: (g) => guest.handle(g),
      onGuestOpen: (r) => guest.openResult(r.from, r.chatId, r.jobId),
      // [workstream P] Telegram Stars Pro plan
      onPro: (r) => this.ai.openPro(r.from, r.chatId),
      onPreCheckout: (q): Promise<PreCheckoutResult> => this.ai.preCheckout(q),
      onPayment: async (p) => {
        await this.ai.handleSuccessfulPayment(p);
      },
      onRefund: async (r) => {
        await this.ai.handleRefunded(r);
      },
      onSubscription: async (u) => {
        await this.ai.handleSubscriptionUpdate(u);
      },
    });
    bot.catch((err) => logger.error("bot_error", { message: String(err.error) }));
    // Webhook rejimida handleUpdate'dan oldin init MAJBURIY (bot ma'lumotini oladi).
    await bot
      .init()
      .catch((err: Error) => logger.warn("bot_init_failed", { message: err.message }));
    this.bot = bot;
    this.initialized = true;
    logger.info("bot_webhook_ready", { mode: this.mode });
  }

  isWebhookMode(): boolean {
    return this.mode === "webhook";
  }

  /** Telegram update'ini grammY bot'ga uzatadi. Bot tayyor bo'lmasa e'tiborsiz. */
  async handleUpdate(update: Update): Promise<void> {
    if (!this.initialized || !this.bot) return;
    await this.bot.handleUpdate(update);
  }
}
