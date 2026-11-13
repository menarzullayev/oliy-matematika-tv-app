import { Module } from "@nestjs/common";
import { BotService } from "./bot.service";
import { TelegramCaptureService } from "./telegram-capture.service";
import { WebhookController } from "./webhook.controller";

/**
 * Bot webhook modul [MP-009]. `BOT_MODE=webhook` bo'lganда faollashadi;
 * aks holda controller 404 qaytaradi (polling — jonli standart rejim).
 */
@Module({
  providers: [BotService, TelegramCaptureService],
  controllers: [WebhookController],
})
export class WebhookModule {}
