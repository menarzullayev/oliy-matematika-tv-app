import {
  Body,
  Controller,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import type { Update } from "grammy/types";
import { logger } from "../../common/logger";
import { BotService } from "./bot.service";
import { SECRET_TOKEN_HEADER, createSecretTokenGate, safeEqual } from "../domain/webhook-secret";

/**
 * Telegram webhook endpoint [MP-009].
 *
 * Yakuniy yo'l: `POST /api/v1/webhook/:secret` (global prefix `api/v1`).
 * `:secret` `WEBHOOK_SECRET` bilan solishtiriladi (Telegram `setWebhook`
 * `secret_token` bilan ham qo'shimcha himoya beriladi).
 *
 * Xavfsizlik: sir mos kelmasa yoki bot webhook rejimida bo'lmasa **404** —
 * endpoint mavjudligini oshkor qilmaymiz. Telegram javob body'sini e'tiborsiz
 * qoldiradi, shuning uchun 200 kifoya.
 *
 * `@SkipThrottle`: Telegram burst yuborishi mumkin; global 60/min limit
 * webhook'ni bloklamasligi kerak.
 */
@SkipThrottle()
@Controller("webhook")
export class WebhookController {
  /** Header gate: TELEGRAM_WEBHOOK_SECRET_TOKEN, fail-closed in production when unset. */
  private readonly gate = createSecretTokenGate({
    onMisconfigured: () =>
      logger.error("webhook_secret_token_missing", {
        hint: "TELEGRAM_WEBHOOK_SECRET_TOKEN not set/invalid; rejecting all webhook updates",
      }),
  });

  constructor(private readonly bot: BotService) {}

  @Post(":secret")
  @HttpCode(200)
  async receive(
    @Param("secret") secret: string,
    @Body() update: Update,
    @Headers(SECRET_TOKEN_HEADER) secretToken?: string | string[],
  ) {
    const expected = process.env.WEBHOOK_SECRET;
    // Polling rejimida yoki sir noto'g'ri bo'lsa — endpoint "yo'q".
    if (!this.bot.isWebhookMode() || !expected || !safeEqual(secret, expected)) {
      throw new NotFoundException();
    }
    // Second factor: Telegram's secret_token header. No detail in the response.
    if (this.gate.check(secretToken) === "mismatch") {
      throw new UnauthorizedException();
    }
    await this.bot.handleUpdate(update);
    return { ok: true };
  }
}
