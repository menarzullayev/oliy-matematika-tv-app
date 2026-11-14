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
  /**
   * Foydalanuvchi masala yubordi (rasm yoki oddiy matn). Qaytgan matn darhol javob (HTML) sifatida yuboriladi
   * (masalan "qabul qilindi" yoki limit xabari). Xato bo'lsa umumiy uzr matni yuboriladi.
   */
  onSolve?: (req: SolveRequest) => Promise<string | SolveReply | void>; // [workstream U] SolveReply = text + keyboard
  /**
   * Inline tugma bosildi (masalan ko'p masalali rasmda tanlov). `toast` — bosgan odamga qisqa bildirishnoma,
   * `edit` — tugmali xabarning yangi matni (tugmalar olib tashlanadi).
   */
  onCallback?: (cb: CallbackRequest) => Promise<{ toast?: string; edit?: string } | void>;
  /**
   * [workstream U] The user pressed the draft stop button (Update.stopped_message_generation). Needs
   * "stopped_message_generation" in the webhook/polling allowed_updates list (owned by the security workstream).
   */
  onStop?: (req: StopRequest) => Promise<void>;
  // [workstream F]
  /** Onboarding: "Namuna masala" button under /start and the static sample. */
  onboarding?: OnboardingHooks;
  /** Guest query (bot summoned in a chat it is not a member of). MUST return quickly (do the slow work in the background). */
  onGuest?: (req: GuestRequest) => Promise<void>;
  /** `/start g_<job id>`: deliver the private result of a guest query. true => handled (no welcome message). */
  onGuestOpen?: (req: { from: TgFrom; chatId: number; jobId: string }) => Promise<boolean>;
  // [/workstream F]
}

// [workstream F] onboarding ("Namuna masala") + guest mode (Bot API 10.0)
/** callback_data of the "Namuna masala" button (handled inside bot-core: it sends a static message, no model, no quota). */
export const OB_SAMPLE_DATA = "ob:sample";
/** Deep-link payload that opens the private result of a guest query: `/start g_<job uuid>` (<= 64 chars). */
export const GUEST_PAYLOAD = /^g_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface OnboardingHooks {
  /** Extra line + button label for /start (language-aware). null => no onboarding button. */
  start(from: TgFrom): Promise<{ greeting: string; sampleLabel: string } | null>;
  /** Pre-solved sample: `markdown` goes out as a rich message, `follow` as a plain HTML message right after. */
  sample(from: TgFrom): Promise<{ markdown: string; follow: string } | null>;
}

/** A guest summons (Update.guest_message) reduced to what the AI side needs. */
export interface GuestRequest {
  queryId: string;
  /** User who summoned the bot (guest_bot_caller_user, else from). The quota is charged to this user. */
  caller: TgFrom;
  /** The task text: the summon text, or the replied-to message when the summon only carries an instruction. "" => none. */
  text: string;
  /** The summon or the replied-to message carries a photo (guest mode cannot download it; the bot asks to send it privately). */
  hasPhoto: boolean;
  chatId?: number;
}

const MENTION_CHARS = /[A-Za-z0-9_]/;

/** Removes `@botUsername` mentions (not `@botUsername2`) from a text. */
function stripMention(text: string, botUsername?: string): string {
  if (!botUsername) return text;
  const lower = text.toLowerCase();
  const needle = `@${botUsername.toLowerCase()}`;
  let out = "";
  let i = 0;
  for (;;) {
    const at = lower.indexOf(needle, i);
    if (at < 0) return out + text.slice(i);
    const end = at + needle.length;
    if (end < text.length && MENTION_CHARS.test(text[end])) {
      out += text.slice(i, end); // a longer username: not ours
    } else {
      out += text.slice(i, at);
    }
    i = end;
  }
}

/** Pure: Update.guest_message -> GuestRequest (null when it is not a usable guest query). */
export function extractGuestRequest(msg: any, botUsername?: string): GuestRequest | null {
  const queryId = typeof msg?.guest_query_id === "string" ? msg.guest_query_id : "";
  const caller = msg?.guest_bot_caller_user ?? msg?.from;
  if (!queryId || !caller || typeof caller.id !== "number" || caller.is_bot) return null;
  const own = stripMention(String(msg.text ?? msg.caption ?? ""), botUsername).replace(/\s+/g, " ").trim();
  const replied = String(msg.reply_to_message?.text ?? msg.reply_to_message?.caption ?? "").trim();
  // the summon text is an instruction ("yech") when it holds no digit; then the replied-to message is the task
  const text = (replied && !/\d/.test(own) ? replied : own).slice(0, 4000);
  const hasPhoto = Array.isArray(msg.photo) || Array.isArray(msg.reply_to_message?.photo);
  return { queryId, caller, text, hasPhoto, chatId: typeof msg.chat?.id === "number" ? msg.chat.id : undefined };
}
// [/workstream F]

// [workstream U] stop button, colored buttons, richer solve replies
/** Inline keyboard as plain JSON (Bot API 9.4 `style` / `icon_custom_emoji_id` and 10.3 `disabled` live on the buttons). */
export interface InlineMarkup {
  inline_keyboard: Array<Array<Record<string, unknown>>>;
}

/** `onSolve` may return a plain HTML string, or this when the reply needs a keyboard (stop / "Pro'ga o'tish"). */
export interface SolveReply {
  text: string;
  keyboard?: InlineMarkup;
  /** Called with the id of the sent message (lets the host remove the keyboard once the job finishes). */
  onSent?: (messageId: number) => void;
}

/** Bot API 10.3 `Update.stopped_message_generation` (MessageGenerationStopped): the user pressed the draft stop button. */
export interface StopRequest {
  /** Private chat id (== the user's Telegram id): the only owner check available, the update carries no `from`. */
  chatId: number;
  draftId: number;
  threadId?: number;
}

/** True if any button carries a style / custom emoji (the colored-button fields that old clients or Telegram may reject). */
export function markupHasStyle(markup: unknown): boolean {
  const rows = (markup as InlineMarkup | undefined)?.inline_keyboard;
  return Array.isArray(rows) && rows.some((r) => Array.isArray(r) && r.some((b) => b && ("style" in b || "icon_custom_emoji_id" in b)));
}

/** Copy of the keyboard without `style` / `icon_custom_emoji_id` (the retry path when Telegram rejects colored buttons). */
export function stripButtonStyle<T extends { inline_keyboard?: unknown }>(markup: T): T {
  const rows = (markup as unknown as InlineMarkup).inline_keyboard;
  if (!Array.isArray(rows)) return markup;
  return { ...markup, inline_keyboard: rows.map((r) => r.map(({ style: _s, icon_custom_emoji_id: _i, ...rest }) => rest)) } as T;
}
// [/workstream U]

export interface CallbackRequest {
  from: TgFrom;
  chatId: number;
  messageId?: number;
  data: string;
}

export interface SolveRequest {
  from: TgFrom;
  chatId: number;
  messageId: number;
  kind: "photo" | "text";
  /** Rasm uchun Telegram file_id (eng katta o'lcham). */
  fileId?: string;
  /** Rasm izohi yoki matnli masalaning o'zi. */
  caption: string;
  /** Telegram e'lon qilgan rasm hajmi (bayt), bo'lsa. Abuse guard uchun. */
  fileSize?: number;
}

// [workstream A] /til: javob yozuvini tanlash (callback_data "lang:<kod>" onCallback orqali boradi)
export const LANG_PROMPT = "Tilni tanlang / Тилни танланг / Выберите язык";
export const LANG_OPTIONS: ReadonlyArray<[string, string]> = [
  ["uz_latn", "🇺🇿 O'zbekcha (lotin)"],
  ["uz_cyrl", "🇺🇿 Ўзбекча (кирилл)"],
  ["ru", "🇷🇺 Русский"],
];
// [/workstream A]

export const SOLVE_ERROR_TEXT = "Kechirasiz, hozir masalani qabul qila olmadim. Birozdan keyin qayta urinib ko'ring.";
export const SOLVE_TEXT_MIN = 3;
/** Admin rasmi file_id emas, yechim uchun ishlatilishi kerakligini bildiradi. */
export const ADMIN_SOLVE_PREFIX = /^\/solve\b/i;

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
export const BENEFITS = `• Milliy sertifikat uslubidagi matematika testlari
• Har savolga to'liq yechim va tushuntirish
• Natijangiz, takrorlash va sertifikat`;
export const WELCOME_BODY = `<b>${BRAND}</b> — matematika va Milliy sertifikatga tayyorgarlik.

${BENEFITS}

Qayerdan boshlaymiz? 👇`;
export const WELCOME_TEXT = `Assalomu alaykum! ${WELCOME_BODY}`;
export const REFERRAL_TEXT = `🎁 Do'stingiz sizni <b>${BRAND}</b>'ga taklif qildi!

${BENEFITS}

Boshlash uchun tugmani bosing 👇`;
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

export interface StartButton {
  label: string;
  url: string;
}

export interface StartReply {
  text: string;
  label: string;
  url: string;
  /** Asosiy tugmadan keyin qatorlab qo'yiladigan qo'shimcha bo'lim tugmalari (faqat mavjud bo'limlar). */
  extra: StartButton[];
}

/** Haqiqatan mavjud bo'limlar (yangi bo'lim qo'shilganda shu yerga qo'shiladi). */
const SECTION_BUTTONS: ReadonlyArray<[string, string]> = [
  ["tests", "📝 Testlar"],
  ["live", "⚡️ Jonli test"],
  ["review", "🔁 Takrorlash"],
  ["psycho", "🧭 Profil o'yini"],
];

const esc = (v: string): string => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** /start javobini hisoblaydi (sof funksiya — Telegram'siz sinaladi). `name` berilsa salomga qo'shiladi (HTML-escape). */
export function buildStartReply(payload: string, webAppUrl: string, name?: string): StartReply {
  const p = (payload ?? "").trim();
  const hello = name?.trim() ? `Salom, <b>${esc(name.trim().slice(0, 64))}</b>! 👋

` : "";
  if (isRefPayload(p)) {
    // referral har bir tugmada saqlanadi — foydalanuvchi qaysi tugmani bossa ham taklif yo'qolmasin
    const extra = SECTION_BUTTONS.map(([t, label]) => ({ label, url: appUrlWithRef(appUrlWith(webAppUrl, t), p) }));
    return { text: hello + REFERRAL_TEXT, label: OPEN_LABEL, url: appUrlWithRef(webAppUrl, p), extra };
  }
  const target = Object.hasOwn(START_TARGETS, p) ? p : "";
  if (target) {
    return { text: TARGET_TEXT, label: START_TARGETS[target], url: appUrlWith(webAppUrl, target), extra: [] };
  }
  return {
    text: hello ? hello + WELCOME_BODY : WELCOME_TEXT, // ism bo'lsa salom bitta
    label: OPEN_LABEL,
    url: webAppUrl,
    extra: SECTION_BUTTONS.map(([t, label]) => ({ label, url: appUrlWith(webAppUrl, t) })),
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
    // [workstream F] guest deep link: show the private result instead of the welcome message
    const payload = String(ctx.match ?? "").trim();
    if (cfg.onGuestOpen && ctx.from && !ctx.from.is_bot && GUEST_PAYLOAD.test(payload)) {
      try {
        if (await cfg.onGuestOpen({ from: ctx.from, chatId: ctx.chat.id, jobId: payload.slice(2) })) return;
      } catch (e) {
        console.error("bot_guest_open_failed", e instanceof Error ? e.message : String(e));
      }
    }
    let ob: { greeting: string; sampleLabel: string } | null = null;
    if (cfg.onboarding && ctx.from && !ctx.from.is_bot) {
      try {
        ob = await cfg.onboarding.start(ctx.from);
      } catch (e) {
        console.error("bot_onboarding_start_failed", e instanceof Error ? e.message : String(e));
      }
    }
    // [/workstream F]
    const r = buildStartReply(String(ctx.match ?? ""), cfg.webAppUrl, ctx.from?.first_name);
    const withOb = !!ob && r.extra.length > 0; // [workstream F] not for single-target deep links
    if (ob && withOb) r.text += `\n\n${ob.greeting}`;
    const kb = new InlineKeyboard().webApp(r.label, r.url);
    // asosiy tugma alohida qatorda, bo'lim tugmalari ikkitadan
    r.extra.forEach((b, i) => {
      if (i % 2 === 0) kb.row();
      kb.webApp(b.label, b.url);
    });
    if (ob && withOb) kb.row().text(ob.sampleLabel, OB_SAMPLE_DATA); // [workstream F] section buttons stay
    await ctx.reply(r.text, { parse_mode: "HTML", reply_markup: kb });
  });

  // [workstream F] "Namuna masala": static pre-solved sample. No model call, no quota, no job.
  bot.callbackQuery(OB_SAMPLE_DATA, async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => {});
    if (!cfg.onboarding || ctx.from.is_bot) return;
    let s: { markdown: string; follow: string } | null = null;
    try {
      s = await cfg.onboarding.sample(ctx.from);
    } catch (e) {
      console.error("bot_onboarding_sample_failed", e instanceof Error ? e.message : String(e));
    }
    if (!s) return;
    const chat_id = ctx.chat?.id ?? ctx.from.id;
    const raw = ctx.api.raw as unknown as Record<string, (p: object) => Promise<unknown>>;
    try {
      await raw.sendRichMessage({ chat_id, rich_message: { markdown: s.markdown } });
    } catch (e) {
      console.error("bot_sample_rich_failed", e instanceof Error ? e.message : String(e));
      await ctx.api.sendMessage(chat_id, esc(s.markdown), { parse_mode: "HTML" }).catch(() => {});
    }
    await ctx.api.sendMessage(chat_id, s.follow, { parse_mode: "HTML" }).catch(() => {});
  });

  // guest mode: Update.guest_message is not in grammY's typed filters, so it is read from the raw update
  bot.use(async (ctx, next) => {
    const gm = (ctx.update as unknown as { guest_message?: unknown }).guest_message;
    if (!gm) return next();
    if (!cfg.onGuest) return;
    const g = extractGuestRequest(gm, ctx.me?.username);
    if (!g) return;
    try {
      await cfg.onGuest(g);
    } catch (e) {
      console.error("bot_onguest_failed", e instanceof Error ? e.message : String(e));
    }
  });
  // [/workstream F]

  // [workstream U] stopped_message_generation is not in grammY's typed filters: read it from the raw update
  bot.use(async (ctx, next) => {
    const s = (ctx.update as unknown as { stopped_message_generation?: { chat?: { id?: unknown; type?: string }; message_thread_id?: unknown; draft_id?: unknown } }).stopped_message_generation;
    if (!s) return next();
    if (!cfg.onStop) return;
    if (typeof s.chat?.id !== "number" || typeof s.draft_id !== "number") return;
    try {
      await cfg.onStop({ chatId: s.chat.id, draftId: s.draft_id, threadId: typeof s.message_thread_id === "number" ? s.message_thread_id : undefined });
    } catch (e) {
      console.error("bot_onstop_failed", e instanceof Error ? e.message : String(e));
    }
  });
  // [/workstream U]

  // [workstream A] /til — til tanlash tugmalari; tanlov "lang:<kod>" callback sifatida onCallback'ga boradi
  bot.command("til", async (ctx) => {
    const kb = new InlineKeyboard();
    LANG_OPTIONS.forEach(([code, label], i) => {
      if (i > 0) kb.row();
      kb.text(label, `lang:${code}`);
    });
    await ctx.reply(LANG_PROMPT, { reply_markup: kb });
  });
  // [/workstream A]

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
    const isAdmin = cfg.adminIds.has(String(ctx.from?.id));
    const msg = ctx.message;
    // Masala rasmi (photo yoki image/* hujjat): oddiy foydalanuvchi uchun yechish; admin uchun faqat "/solve" izohi bilan
    const imgSize = msg?.photo?.length ? msg.photo[msg.photo.length - 1].file_size : msg?.document?.file_size;
    const imgFileId = msg?.photo?.length
      ? msg.photo[msg.photo.length - 1].file_id
      : msg?.document?.mime_type?.startsWith("image/")
        ? msg.document.file_id
        : "";
    const caption = String(msg?.caption ?? "").trim();
    if (imgFileId && cfg.onSolve && ctx.from && !ctx.from.is_bot && (!isAdmin || ADMIN_SOLVE_PREFIX.test(caption))) {
      await dispatchSolve(ctx, cfg, { kind: "photo", fileId: imgFileId, fileSize: imgSize, caption: caption.replace(ADMIN_SOLVE_PREFIX, "").trim() });
      return;
    }
    if (!isAdmin) return;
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

  /** Inline tugmalar (masalan "qaysi masalani yechay?"). Xato bo'lsa jim: bosgan odamga umumiy bildirishnoma. */
  bot.on("callback_query:data", async (ctx) => {
    if (!cfg.onCallback || ctx.from.is_bot) return;
    let r: { toast?: string; edit?: string } | void = undefined;
    try {
      r = await cfg.onCallback({
        from: ctx.from,
        chatId: ctx.chat?.id ?? ctx.from.id,
        messageId: ctx.callbackQuery.message?.message_id,
        data: ctx.callbackQuery.data,
      });
    } catch (e) {
      console.error("bot_oncallback_failed", e instanceof Error ? e.message : String(e));
      r = { toast: "Xatolik, qayta urinib ko'ring" };
    }
    try {
      await ctx.answerCallbackQuery({ text: r?.toast });
      if (r?.edit && ctx.callbackQuery.message) await ctx.editMessageText(r.edit, { parse_mode: "HTML" });
    } catch (e) {
      console.error("bot_callback_reply_failed", e instanceof Error ? e.message : String(e));
    }
  });

  /** Oddiy matn (buyruq emas): matnli masala sifatida qabul qilinadi. */
  bot.on("message:text", async (ctx) => {
    const text = ctx.message.text.trim();
    if (!cfg.onSolve || !ctx.from || ctx.from.is_bot || text.startsWith("/") || text.length < SOLVE_TEXT_MIN) return;
    await dispatchSolve(ctx, cfg, { kind: "text", caption: text });
  });
}

async function dispatchSolve(
  ctx: { from?: TgFrom; chat: { id: number }; message?: { message_id: number }; reply: (t: string, o?: object) => Promise<unknown> },
  // (`reply` resolves to the sent Message in grammY)
  cfg: HandlerConfig,
  part: { kind: "photo" | "text"; fileId?: string; fileSize?: number; caption: string },
): Promise<void> {
  let reply: string | SolveReply | void;
  try {
    reply = await cfg.onSolve!({ from: ctx.from!, chatId: ctx.chat.id, messageId: ctx.message!.message_id, ...part });
  } catch (e) {
    console.error("bot_onsolve_failed", e instanceof Error ? e.message : String(e));
    reply = SOLVE_ERROR_TEXT;
  }
  if (!reply) return;
  // [workstream U] a reply may carry a keyboard; colored buttons are retried once without style if Telegram rejects them
  const r: SolveReply = typeof reply === "string" ? { text: reply } : reply;
  if (!r.text) return;
  const base = { parse_mode: "HTML" as const, reply_parameters: { message_id: ctx.message!.message_id } };
  let sent: unknown;
  try {
    sent = await ctx.reply(r.text, r.keyboard ? { ...base, reply_markup: r.keyboard } : base);
  } catch (e) {
    if (!r.keyboard || !markupHasStyle(r.keyboard)) throw e;
    console.error("bot_reply_style_rejected", e instanceof Error ? e.message : String(e));
    sent = await ctx.reply(r.text, { ...base, reply_markup: stripButtonStyle(r.keyboard) });
  }
  const id = (sent as { message_id?: number } | undefined)?.message_id;
  if (r.onSent && typeof id === "number") {
    try {
      r.onSent(id);
    } catch {}
  }
  // [/workstream U]
}

export function parseAdminIds(raw: string | undefined): Set<string> {
  return new Set((raw ?? "").split(",").map((s) => s.trim()).filter(Boolean));
}
