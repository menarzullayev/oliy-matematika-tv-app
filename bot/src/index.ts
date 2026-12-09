import { config } from "dotenv";
import { resolve } from "path";
config({ path: resolve(__dirname, "../../.env") });

import { closeSync, openSync, utimesSync } from "fs";
import { Bot } from "grammy";
import { parseAdminIds, registerHandlers } from "@malakapro/bot-core";
import {
  TELEGRAM_ALLOWED_UPDATES,
  publishBotCommands,
} from "@malakapro/bot-core/dist/telegram-config";

/**
 * Heartbeat — jarayon PID-namespace tufayli jaildan `ps` bilan ko'rinmaydi.
 * Shu fayl mtime'i "bot tirik" signalidir (watchdog shuni o'qiydi).
 */
// DEF-003: eski MalakaPro (jonli) bilan TO'QNASHMASLIK uchun yo'l sozlanadi; standart — alohida oliymat katalogi.
const HEARTBEAT = process.env.BOT_HEARTBEAT_FILE || "/home/hsm/logs/oliymat/bot.heartbeat";
function beat(): void {
  try {
    utimesSync(HEARTBEAT, new Date(), new Date());
  } catch {
    try {
      closeSync(openSync(HEARTBEAT, "w"));
    } catch {
      /* log papkasi yo'q — e'tibor bermaymiz */
    }
  }
}

// Jim o'lishning oldini olamiz: sabab HAR DOIM logga tushsin.
process.on("unhandledRejection", (e) => {
  // eslint-disable-next-line no-console
  console.error("[malakapro-bot] unhandledRejection", e);
});
process.on("uncaughtException", (e) => {
  // eslint-disable-next-line no-console
  console.error("[malakapro-bot] uncaughtException", e);
});

const token = process.env.BOT_TOKEN;
if (!token) {
  // eslint-disable-next-line no-console
  console.error("[malakapro-bot] BOT_TOKEN yo'q");
  process.exit(1);
}
const webAppUrl = process.env.WEBAPP_URL || "https://example.com";

const bot = new Bot(token);

// DEF-030: handler'lar API'dagi webhook boti bilan YAGONA manbadan (@malakapro/bot-core).
registerHandlers(bot, { webAppUrl, adminIds: parseAdminIds(process.env.ROOT_TELEGRAM_IDS) });

bot.catch((err) => {
  // eslint-disable-next-line no-console
  console.error("[malakapro-bot] error", err.error);
});

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Deploy paytida eski nusxa o'ldirilsa ham Telegram uning long-poll ulanishini
 * ~30 soniyagacha ushlab turadi va yangi nusxa `409 Conflict` oladi. Ilgari bu
 * jarayonni butunlay o'ldirar edi (supervisor yo'q — bot o'lik qolardi).
 * Endi 409/tarmoq xatosida qayta urinamiz.
 */
async function startWithRetry(): Promise<void> {
  const MAX_TRIES = 24; // ~2 daqiqa
  for (let i = 1; i <= MAX_TRIES; i++) {
    try {
      await bot.start({
        // Same list as the webhook (single constant in bot-core).
        allowed_updates: [...TELEGRAM_ALLOWED_UPDATES] as unknown as NonNullable<
          Parameters<typeof bot.start>[0]
        >["allowed_updates"],
        onStart: () => {
          // eslint-disable-next-line no-console
          console.log("[malakapro-bot] polling ishga tushdi");
        },
      });
      return; // bot.stop() chaqirilganda normal chiqish
    } catch (e) {
      const code = (e as { error_code?: number }).error_code;
      const fatal = code != null && code !== 409;
      if (fatal || i === MAX_TRIES) throw e;
      // eslint-disable-next-line no-console
      console.warn(
        `[malakapro-bot] ${code ?? "tarmoq"} — 5s dan keyin qayta urinish (${i}/${MAX_TRIES})`,
      );
      await sleep(5000);
    }
  }
}

async function main(): Promise<void> {
  await bot.api
    .setChatMenuButton({
      menu_button: { type: "web_app", text: "Oliy Matematika TV", web_app: { url: webAppUrl } },
    })
    .catch(() => undefined);
  // default + uz/ru/en menus: /start /solve /til /help
  await publishBotCommands(bot.api);

  beat();
  setInterval(beat, 30_000).unref(); // tirik ekanini doimiy bildiradi (retry paytida ham)

  const mode = process.env.BOT_MODE || "polling";
  if (mode === "polling") {
    await startWithRetry();
  } else {
    // eslint-disable-next-line no-console
    console.log("[malakapro-bot] webhook rejimi — update'lar api orqali qabul qilinadi");
  }
}

// Testlar uchun (handler'ni Telegram'siz tekshirish): jonli oqimga ta'sir qilmaydi.
export { bot };

void main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error("[malakapro-bot] ishga tushmadi", e);
  process.exit(1);
});
