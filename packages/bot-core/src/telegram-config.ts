/**
 * Shared Telegram configuration: ONE source of truth for the polling bot (`bot/`),
 * the webhook script (`api/scripts/telegram-webhook.mjs`) and the API.
 * Kept in its own file (not index.ts) and reachable as
 * `@malakapro/bot-core/dist/telegram-config.js`.
 */

/**
 * Update types the bot asks Telegram to deliver (webhook `allowed_updates` AND
 * polling `getUpdates.allowed_updates` MUST be identical).
 * Field names verified against the Bot API changelog data in docs/qa/telegram-raw/botapi_update_types.json:
 *  - guest_message (10.0), message_reaction (7.0), pre_checkout_query (3.0),
 *    subscription (10.2, BotSubscriptionUpdated), stopped_message_generation (10.3).
 * Note: message_reaction only arrives where the bot is allowed to see reactions.
 */
export const TELEGRAM_ALLOWED_UPDATES: readonly string[] = Object.freeze([
  "message",
  "my_chat_member",
  "callback_query",
  "guest_message",
  "message_reaction",
  "pre_checkout_query",
  "stopped_message_generation",
  "subscription",
]);

export interface BotCommandDef {
  command: string;
  description: string;
}

/** Command menu per language (Telegram: description 3-256 chars, command lowercase a-z0-9_). */
export const BOT_COMMANDS: Readonly<
  Record<"default" | "uz" | "ru" | "en", readonly BotCommandDef[]>
> = Object.freeze({
  default: [
    { command: "start", description: "Botni ishga tushirish" },
    { command: "solve", description: "Masalani yechish" },
    { command: "til", description: "Tilni o'zgartirish" },
    { command: "help", description: "Yordam" },
  ],
  uz: [
    { command: "start", description: "Botni ishga tushirish" },
    { command: "solve", description: "Masalani yechish" },
    { command: "til", description: "Tilni o'zgartirish" },
    { command: "help", description: "Yordam" },
  ],
  ru: [
    { command: "start", description: "Запустить бота" },
    { command: "solve", description: "Решить задачу" },
    { command: "til", description: "Сменить язык" },
    { command: "help", description: "Помощь" },
  ],
  en: [
    { command: "start", description: "Start the bot" },
    { command: "solve", description: "Solve a problem" },
    { command: "til", description: "Change language" },
    { command: "help", description: "Help" },
  ],
});

/** Minimal API shape needed to publish the command menus (grammY `bot.api` satisfies it). */
export interface SetMyCommandsApi {
  setMyCommands(commands: BotCommandDef[], other?: { language_code?: string }): Promise<unknown>;
}

/** Publishes default + uz/ru/en command menus. Never throws; returns the number of failures. */
export async function publishBotCommands(api: SetMyCommandsApi): Promise<number> {
  let failed = 0;
  for (const key of ["default", "uz", "ru", "en"] as const) {
    const list = BOT_COMMANDS[key].map((c) => ({ ...c }));
    try {
      if (key === "default") await api.setMyCommands(list);
      else await api.setMyCommands(list, { language_code: key });
    } catch {
      failed++;
    }
  }
  return failed;
}
