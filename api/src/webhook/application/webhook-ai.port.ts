/**
 * Ports of the webhook: what the Telegram side needs from the ai feature and from storage.
 * Plain types only. Payloads cross this boundary as `unknown` and are narrowed by the module adapter
 * (webhook.module.ts), where the ai types are known. Shortcut: typed payloads, when the ai shapes move to shared/domain.
 */

export const WEBHOOK_AI = Symbol("WEBHOOK_AI");
export const WEBHOOK_CAPTURE = Symbol("WEBHOOK_CAPTURE");

/** A Bot API call: the method, its JSON body, Telegram's answer. */
export type TelegramCall = (
  token: string,
  method: string,
  body: Record<string, unknown>,
) => Promise<{ ok: boolean; description?: string }>;

export type PreCheckoutResult = { ok: true } | { ok: false; error: string };

/** What a callback answer may carry (the toast, an edited text, a keyboard); the keyboard is typed by the adapter. */
export type CallbackReply = { toast?: string; edit?: string; markup?: unknown } | void;

export interface WebhookGuest {
  notifyDone(jobId: string, text: string): boolean;
  handle(update: unknown): Promise<void>;
  openResult(from: unknown, chatId: unknown, jobId: unknown): Promise<boolean>;
}

export interface WebhookAi {
  setGuestHook(hook: (jobId: string, text: string) => boolean): void;
  createGuest(
    tg: (
      method: string,
      body: Record<string, unknown>,
    ) => Promise<{ ok: boolean; description?: string }>,
    botUsername: () => string,
  ): WebhookGuest;
  onboarding(): unknown;
  bindReferral(telegramId: number, refId: string): Promise<void>;
  parseRefPayload(payload: string): string | null;
  telegramCall: TelegramCall;
  handleRequest(
    req: unknown,
    out: { keyboard?: unknown; onSent?: (messageId: number) => void },
  ): Promise<string>;
  handleStopUpdate(r: unknown): Promise<void>;
  handleCallback(cb: unknown): Promise<CallbackReply>;
  handleReaction(r: unknown): Promise<unknown>;
  openPro(from: unknown, chatId: number): Promise<void>;
  preCheckout(q: unknown): Promise<PreCheckoutResult>;
  handleSuccessfulPayment(p: unknown): Promise<unknown>;
  handleRefunded(r: unknown): Promise<unknown>;
  handleSubscriptionUpdate(u: unknown): Promise<unknown>;
}

export interface WebhookCapture {
  recordStart(from: unknown, param: string): Promise<void>;
  setBlocked(id: unknown, blocked: unknown): Promise<void>;
}
