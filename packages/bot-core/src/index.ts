import { Bot, InlineKeyboard } from "grammy";

/**
 * Bot handler'lari — polling (`bot/`) va webhook (`api/`) rejimlari UCHUN YAGONA manba (DEF-030).
 * Ilgari webhook rejimidagi API boti faqat oddiy /start'ni bilar, referral (`ref_`), bo'lim chuqur
 * havolalari va admin media handler'i faqat polling jarayonida edi -> referral jim ishlamas edi.
 */
export interface HandlerConfig {
  /** Mini App manzili (https). */
  webAppUrl: string;
  /** Faqat shu Telegram ID'lar media yuborganda file_id oladi. */
  adminIds: ReadonlySet<string>;
  /** /start bosilganda (DB yozuvi uchun). Xato /start javobini to'sMAYDI. */
  onStart?: (from: TgFrom, startParam: string) => Promise<void>;
  /** Foydalanuvchi botni bloklasa/qayta yoqsa (my_chat_member, faqat private chat). */
  onBotBlocked?: (userId: number, blocked: boolean) => Promise<void>;
}

/** Telegram `message.from` dan bizga kerak bo'lgan qism. */
export interface TgFrom {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
}

export const BRAND = "Oliy Matematika TV";
export const OPEN_LABEL = `🚀 ${BRAND}'ni ochish`;
export const WELCOME_TEXT = `Assalomu alaykum! <b>${BRAND}</b> — matematika va Milliy sertifikatga tayyorgarlik.\n\nMini App'ni ochish uchun tugmani bosing 👇`;
export const REFERRAL_TEXT = `🎁 Do'stingiz sizni <b>${BRAND}</b>'ga taklif qildi!\n\nBoshlash uchun tugmani bosing 👇`;
export const TARGET_TEXT = "Davom etamizmi? Quyidagi tugma sizni to'g'ridan-to'g'ri kerakli bo'limga olib boradi 👇";

/**
 * Deep-link payloadlari: `/start <target>`. `?startapp=` ISHLATILMAYDI — u BotFather'da "Main Mini App"
 * yoqilishini talab qiladi (has_main_web_app); `?start=` har doim ishlaydi. Target Mini App'ga `?p=` bilan uzatiladi.
 */
export const START_TARGETS: Readonly<Record<string, string>> = {
  tests: "📝 Testlarga o'tish",
  live: "⚡️ Jonli testga o'tish",
  review: "🔁 Takrorlashni boshlash",
  psycho: "🧭 Profil o'yinini ochish",
};

function withParam(base: string, key: string, value: string): string {
  try {
    const u = new URL(base);
    u.searchParams.set(key, value);
    return u.toString();
  } catch {
    return base;
  }
}

export const appUrlWith = (base: string, target: string): string => (target ? withParam(base, "p", target) : base);
export const appUrlWithRef = (base: string, ref: string): string => withParam(base, "ref", ref);

/** Telegram start-payload: A-Z a-z 0-9 _ - (max 64). `ref_<id>` formatini tekshiradi. */
export function isRefPayload(payload: string): boolean {
  return /^ref_[A-Za-z0-9_-]{1,59}$/.test(payload);
}

export interface StartReply {
  text: string;
  label: string;
  url: string;
}

/** /start javobini hisoblaydi (sof funksiya — Telegram'siz sinaladi). */
export function buildStartReply(payload: string, webAppUrl: string): StartReply {
  const p = (payload ?? "").trim();
  if (isRefPayload(p)) return { text: REFERRAL_TEXT, label: OPEN_LABEL, url: appUrlWithRef(webAppUrl, p) };
  const target = Object.hasOwn(START_TARGETS, p) ? p : "";
  return {
    text: target ? TARGET_TEXT : WELCOME_TEXT,
    label: target ? START_TARGETS[target] : OPEN_LABEL,
    url: appUrlWith(webAppUrl, target),
  };
}

const MEDIA = ["message:video", "message:audio", "message:voice", "message:photo", "message:document"] as const;

export function registerHandlers(bot: Bot, cfg: HandlerConfig): void {
  bot.command("start", async (ctx) => {
    if (cfg.onStart && ctx.from && !ctx.from.is_bot) {
      try {
        await cfg.onStart(ctx.from, String(ctx.match ?? "").trim());
      } catch (e) {
        console.error("bot_onstart_failed", e instanceof Error ? e.message : String(e));
      }
    }
    const r = buildStartReply(String(ctx.match ?? ""), cfg.webAppUrl);
    await ctx.reply(r.text, { parse_mode: "HTML", reply_markup: new InlineKeyboard().webApp(r.label, r.url) });
  });

  bot.on("my_chat_member", async (ctx) => {
    const u = ctx.myChatMember;
    if (!cfg.onBotBlocked || u.chat.type !== "private") return;
    const status = u.new_chat_member.status;
    if (status !== "kicked" && status !== "member") return;
    try {
      await cfg.onBotBlocked(u.from.id, status === "kicked");
    } catch (e) {
      console.error("bot_blocked_hook_failed", e instanceof Error ? e.message : String(e));
    }
  });

  /**
   * [gibrid] Admin media yuborsa — Telegram file_id qaytariladi (Mini App admin panelida
   * "Telegram media qo'shish"ga joylanadi). Oddiy foydalanuvchiga file_id BERILMAYDI.
   */
  bot.on([...MEDIA], async (ctx) => {
    if (!cfg.adminIds.has(String(ctx.from?.id))) return;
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
}

export function parseAdminIds(raw: string | undefined): Set<string> {
  return new Set((raw ?? "").split(",").map((s) => s.trim()).filter(Boolean));
}
