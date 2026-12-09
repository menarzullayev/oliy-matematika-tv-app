/**
 * /help text (uz/ru/en) + a tiny registerable handler.
 * Wiring (done by the merger in packages/bot-core/src/index.ts, inside registerHandlers):
 *   import { registerHelp } from "<api>/webhook/help-text";   // or move this file into bot-core
 *   registerHelp(bot);
 * It only needs `bot.command(name, handler)` and `ctx.reply`, so it works with grammY.
 */

export type HelpLang = "uz" | "ru" | "en";

const HELP: Record<HelpLang, string> = {
  uz: [
    "Oliy Matematika TV yordamchisi",
    "",
    "Masalani rasm yoki matn ko'rinishida yuboring, men yechib beraman.",
    "",
    "/start - botni ishga tushirish",
    "/solve - masalani yechish",
    "/til - tilni o'zgartirish",
    "/help - shu yordam",
  ].join("\n"),
  ru: [
    "Помощник Oliy Matematika TV",
    "",
    "Отправьте задачу фото или текстом, и я её решу.",
    "",
    "/start - запустить бота",
    "/solve - решить задачу",
    "/til - сменить язык",
    "/help - эта справка",
  ].join("\n"),
  en: [
    "Oliy Matematika TV assistant",
    "",
    "Send a problem as a photo or text and I will solve it.",
    "",
    "/start - start the bot",
    "/solve - solve a problem",
    "/til - change language",
    "/help - this help",
  ].join("\n"),
};

/** Maps a Telegram language_code (e.g. "ru", "en-US", "uz") to a supported language; default uz. */
export function pickHelpLang(code: unknown): HelpLang {
  if (typeof code !== "string") return "uz";
  const base = code.toLowerCase().split(/[-_]/)[0];
  return base === "ru" || base === "en" || base === "uz" ? base : "uz";
}

export function helpText(lang?: unknown): string {
  return HELP[pickHelpLang(lang)];
}

interface HelpCtx {
  from?: { language_code?: string };
  reply(text: string): unknown;
}
export interface HelpBot {
  command(name: string, handler: (ctx: HelpCtx) => unknown): unknown;
}

/**
 * Registers `/help`. `resolveLang` may return the user's saved language (e.g. from /til);
 * if it returns nothing, Telegram's language_code is used.
 */
export function registerHelp(
  bot: HelpBot,
  resolveLang?: (ctx: HelpCtx) => string | undefined,
): void {
  bot.command("help", async (ctx) => {
    await ctx.reply(helpText(resolveLang?.(ctx) ?? ctx.from?.language_code));
  });
}
