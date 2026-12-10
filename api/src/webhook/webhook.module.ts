import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module";
import { AiSolveService, fetchRetry } from "../ai/ai-solve.service";
import { AiQueueService } from "../ai/ai-queue.service";
import { AiGuest } from "../ai/ai-guest";
import { makeOnboarding } from "../ai/ai-onboarding";
import { bindReferral, parseRefPayload } from "../ai/ai-referral";
import type { AiProService } from "../ai/ai-pro";
import { PrismaService } from "../prisma/prisma.service";
import { WEBHOOK_AI, WEBHOOK_CAPTURE, type WebhookAi } from "./application/webhook-ai.port";
import { makeTelegramCall } from "./infrastructure/telegram-call";
import { TelegramCaptureService } from "./infrastructure/telegram-capture.service";
import { WebhookController } from "./presentation/webhook.controller";
import { BotService } from "./presentation/bot.service";

type Arg<F> = F extends (a: infer A, ...rest: never[]) => unknown ? A : never;

/**
 * The adapter the webhook's ports are built from. The ai services are narrowed here, where their types are known:
 * the webhook side only sees `unknown` payloads (see application/webhook-ai.port.ts).
 */
function makeWebhookAi(
  ai: AiSolveService,
  queue: AiQueueService,
  prisma: PrismaService,
): WebhookAi {
  const pro: AiProService = ai.pro;
  return {
    setGuestHook: (hook) => {
      ai.guestHook = hook;
    },
    createGuest: (tg, botUsername) =>
      new AiGuest({
        prisma,
        queue,
        guard: ai.guard,
        classifier: () => ai.classifier,
        tg,
        botUsername,
      }),
    onboarding: () => makeOnboarding(prisma),
    bindReferral: (telegramId, refId) =>
      bindReferral(prisma, telegramId, refId).then(() => undefined),
    parseRefPayload: (payload) => parseRefPayload(payload),
    telegramCall: makeTelegramCall(fetchRetry),
    handleRequest: (req, out) =>
      ai.handleRequest(
        req as Parameters<AiSolveService["handleRequest"]>[0],
        out as Parameters<AiSolveService["handleRequest"]>[1],
      ),
    handleStopUpdate: (r) =>
      ai.handleStopUpdate(r as Arg<AiSolveService["handleStopUpdate"]>).then(() => undefined),
    handleCallback: (cb) =>
      ai.handleCallback(cb as Parameters<AiSolveService["handleCallback"]>[0]),
    handleReaction: (r) => ai.handleReaction(r as Parameters<AiSolveService["handleReaction"]>[0]),
    openPro: (from, chatId) => pro.openPro(from as Parameters<AiProService["openPro"]>[0], chatId),
    preCheckout: (q) => pro.preCheckout(q as Parameters<AiProService["preCheckout"]>[0]),
    handleSuccessfulPayment: (p) =>
      pro.handleSuccessfulPayment(p as Parameters<AiProService["handleSuccessfulPayment"]>[0]),
    handleRefunded: (r) => pro.handleRefunded(r as Parameters<AiProService["handleRefunded"]>[0]),
    handleSubscriptionUpdate: (u) =>
      pro.handleSubscriptionUpdate(u as Parameters<AiProService["handleSubscriptionUpdate"]>[0]),
  };
}

/**
 * Bot webhook modul [MP-009]. `BOT_MODE=webhook` bo'lganда faollashadi;
 * aks holda controller 404 qaytaradi (polling — jonli standart rejim).
 */
@Module({
  imports: [AiModule],
  providers: [
    BotService,
    TelegramCaptureService,
    { provide: WEBHOOK_CAPTURE, useExisting: TelegramCaptureService },
    {
      provide: WEBHOOK_AI,
      inject: [AiSolveService, AiQueueService, PrismaService],
      useFactory: makeWebhookAi,
    },
  ],
  controllers: [WebhookController],
})
export class WebhookModule {}
