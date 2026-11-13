import { Injectable, OnModuleInit } from "@nestjs/common";
import { Bot, InlineKeyboard } from "grammy";
import type { Update } from "grammy/types";
import { logger } from "../common/logger";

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
 * Handler'lar `bot/src/index.ts` bilan bir xil (/start → Mini App tugmasi).
 */
@Injectable()
export class BotService implements OnModuleInit {
  private bot: Bot | null = null;
  private initialized = false;
  readonly mode = process.env.BOT_MODE || "polling";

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
    bot.command("start", async (ctx) => {
      const kb = new InlineKeyboard().webApp("🚀 Oliy Matematika TV'ni ochish", webAppUrl);
      await ctx.reply(
        "Assalomu alaykum! <b>Oliy Matematika TV</b> — matematika va Milliy sertifikatga tayyorgarlik.\n\nMini App'ni ochish uchun tugmani bosing 👇",
        { parse_mode: "HTML", reply_markup: kb },
      );
    });
    bot.catch((err) => logger.error("bot_error", { message: String(err.error) }));
    // Webhook rejimida handleUpdate'dan oldin init MAJBURIY (bot ma'lumotini oladi).
    await bot.init().catch((err: Error) => logger.warn("bot_init_failed", { message: err.message }));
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
