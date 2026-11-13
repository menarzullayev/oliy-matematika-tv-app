import { config } from "dotenv";
import { resolve } from "path";
config({ path: resolve(__dirname, "../../.env") });

import { closeSync, openSync, utimesSync } from "fs";
import { Bot, InlineKeyboard } from "grammy";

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
// [gibrid] Faqat adminlar media yuborganda file_id qaytariladi (oddiy userga sizmasin).
const ADMIN_IDS = new Set(
  (process.env.ROOT_TELEGRAM_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
);

const bot = new Bot(token);

/**
 * [№14] Deep-link payloadlari: `/start <target>` (re-engagement xabarlaridagi
 * tugmadan keladi). `?startapp=` ishlatilmaydi — u BotFather'да "Main Mini App"
 * yoqilishini talab qiladi (has_main_web_app), aks holda klient
 * "Bot Application not found" deydi. `?start=` esa har doim ishlaydi.
 * Target Mini App'ga URL query (`?p=`) orqali uzatiladi.
 */
const START_TARGETS: Record<string, string> = {
  tests: "📝 Testlarga o'tish",
  live: "⚡️ Jonli testga o'tish",
  review: "🔁 Takrorlashni boshlash",
  psycho: "🧭 Profil o'yinini ochish",
};

/** `?p=<target>` ni xavfsiz qo'shadi (yo'l/slash normallashtiriladi). */
function appUrlWith(target: string): string {
  if (!target) return webAppUrl;
  try {
    const u = new URL(webAppUrl);
    u.searchParams.set("p", target);
    return u.toString();
  } catch {
    return webAppUrl;
  }
}

/** [referral] `?ref=ref_<id>` — Mini App birinchi kirishда avto-claim qiladi. */
function appUrlWithRef(ref: string): string {
  try {
    const u = new URL(webAppUrl);
    u.searchParams.set("ref", ref);
    return u.toString();
  } catch {
    return webAppUrl;
  }
}

bot.command("start", async (ctx) => {
  const payload = (ctx.match ?? "").trim();
  // [referral] `ref_<id>` — do'st taklif havolasi: Mini App'ga ?ref= bilan uzatamiz.
  if (payload.startsWith("ref_")) {
    await ctx.reply(
      "🎁 Do'stingiz sizni <b>Oliy Matematika TV</b>'ga taklif qildi!\n\nBoshlash uchun tugmani bosing 👇",
      { parse_mode: "HTML", reply_markup: new InlineKeyboard().webApp("🚀 Oliy Matematika TV'ni ochish", appUrlWithRef(payload)) },
    );
    return;
  }
  const target = Object.hasOwn(START_TARGETS, payload) ? payload : "";
  const url = appUrlWith(target);
  const label = target ? START_TARGETS[target] : "🚀 Oliy Matematika TV'ni ochish";
  const text = target
    ? "Davom etamizmi? Quyidagi tugma sizni to'g'ridan-to'g'ri kerakli bo'limga olib boradi 👇"
    : "Assalomu alaykum! <b>Oliy Matematika TV</b> — matematika va Milliy sertifikatga tayyorgarlik.\n\nMini App'ni ochish uchun tugmani bosing 👇";
  await ctx.reply(text, {
    parse_mode: "HTML",
    reply_markup: new InlineKeyboard().webApp(label, url),
  });
});

/**
 * [gibrid] Admin media (video/audio/photo/document) yuborsa — Telegram file_id'ni
 * qaytaradi. Admin uni Mini App admin panelida "Telegram media qo'shish"ga joylaydi
 * (katta video o'z serverimizda saqlanmaydi). Oddiy foydalanuvchiga file_id BERILMAYDI.
 */
bot.on(["message:video", "message:audio", "message:voice", "message:photo", "message:document"], async (ctx) => {
  if (!ADMIN_IDS.has(String(ctx.from?.id))) return;
  const msg = ctx.message;
  let fileId = "";
  let type = "";
  if (msg?.video) {
    fileId = msg.video.file_id;
    type = "video";
  } else if (msg?.audio) {
    fileId = msg.audio.file_id;
    type = "audio";
  } else if (msg?.voice) {
    fileId = msg.voice.file_id;
    type = "audio";
  } else if (msg?.photo?.length) {
    fileId = msg.photo[msg.photo.length - 1].file_id; // eng katta o'lcham
    type = "image";
  } else if (msg?.document) {
    fileId = msg.document.file_id;
    const m = msg.document.mime_type ?? "";
    type = m.startsWith("video/") ? "video" : m.startsWith("audio/") ? "audio" : m.startsWith("image/") ? "image" : "document";
  }
  if (!fileId) return;
  await ctx.reply(
    `📎 <b>Telegram file_id</b> (turi: <b>${type}</b>):\n<code>${fileId}</code>\n\n` +
      `Mini App → Admin → Materiallar → mavzu → "Telegram media qo'shish"ga joylang.`,
    { parse_mode: "HTML" },
  );
});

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
      console.warn(`[malakapro-bot] ${code ?? "tarmoq"} — 5s dan keyin qayta urinish (${i}/${MAX_TRIES})`);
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
  await bot.api
    .setMyCommands([{ command: "start", description: "Botni ishga tushirish" }])
    .catch(() => undefined);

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
