/**
 * [workstream U] Button helpers: colored buttons (Bot API 9.4 `style`, `icon_custom_emoji_id`), brand custom emoji,
 * the "Pro'ga o'tish" upsell keyboard and the style-rejected retry. Pure helpers, no I/O except `callWithStyleFallback`.
 */
import { markupHasStyle, stripButtonStyle } from "@malakapro/bot-core";
import type { ReplyLang } from "../domain/lang";
import type { DenyReason, QuotaIntent } from "../domain/quota";

/** Bot API 9.4 InlineKeyboardButton.style: "danger" (red), "success" (green), "primary" (blue). ("link" is 10.x and callback-only: not used.) */
export type ButtonStyle = "danger" | "success" | "primary";
export const BUTTON_STYLES: readonly ButtonStyle[] = ["danger", "success", "primary"];

// a type alias (not an interface) so a Btn is assignable to the plain-JSON button shape of bot-core's InlineMarkup
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- an interface has no index signature, so it would not be assignable to bot-core's InlineMarkup
export type Btn = {
  text: string;
  callback_data: string;
  style?: ButtonStyle;
  icon_custom_emoji_id?: string;
};
export interface Markup {
  inline_keyboard: Record<string, unknown>[][];
}

/** Callback button; an unknown style value is dropped (Telegram would reject the whole message). */
export function btn(
  text: string,
  data: string,
  style?: ButtonStyle,
  iconCustomEmojiId?: string,
): Btn {
  const b: Btn = { text, callback_data: data };
  if (style && (BUTTON_STYLES as readonly string[]).includes(style)) b.style = style;
  if (iconCustomEmojiId && /^\d{5,32}$/.test(iconCustomEmojiId))
    b.icon_custom_emoji_id = iconCustomEmojiId;
  return b;
}

/** Optional brand custom emoji for the main button (env BRAND_CUSTOM_EMOJI_ID: digits only, else ignored => plain button). */
export function brandEmojiId(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  const v = (env.BRAND_CUSTOM_EMOJI_ID ?? "").trim();
  return /^\d{5,32}$/.test(v) ? v : undefined;
}

/** The main (green) action button, with the brand emoji when configured. */
export const mainBtn = (
  text: string,
  data: string,
  env: Record<string, string | undefined> = process.env,
): Btn => btn(text, data, "success", brandEmojiId(env));

/** Retry only on errors that can be about the keyboard; never on permanent delivery errors (it would just double the failure). */
const PERMANENT_ERR =
  /forbidden|blocked|chat not found|deactivated|too many requests|retry after|thread|user is deleted/i;

/**
 * Sends with colored buttons; if Telegram rejects the call and the markup has `style` / `icon_custom_emoji_id`,
 * it is retried ONCE without them (same body otherwise). Returns the final response.
 */
export async function callWithStyleFallback<R extends { ok: boolean; description?: string }>(
  call: (method: string, body: Record<string, unknown>) => Promise<R>,
  method: string,
  body: Record<string, unknown>,
  onRetry?: (description: string) => void,
): Promise<R> {
  let r: R | undefined;
  let err: unknown;
  try {
    r = await call(method, body);
  } catch (e) {
    err = e;
  }
  const markup = body.reply_markup;
  if (!markupHasStyle(markup)) {
    if (err) throw err;
    return r!;
  }
  if (r?.ok) return r;
  const desc = r ? String(r.description ?? "") : String((err as Error)?.message ?? err);
  if (r && PERMANENT_ERR.test(desc)) return r;
  onRetry?.(desc.slice(0, 120));
  return call(method, { ...body, reply_markup: stripButtonStyle(markup as Markup) });
}

// ───────────── "Pro'ga o'tish" (decision 10b) ─────────────

/** callback_data of the upsell button. The handler is implemented by the Pro/Stars workstream. */
export const PRO_OPEN_DATA = "pro:open";

const PRO_LABEL: Record<ReplyLang, string> = {
  uz_latn: "⭐ Pro'ga o'tish",
  uz_cyrl: "⭐ Pro'га ўтиш",
  ru: "⭐ Перейти на Pro",
};

/** Active (not disabled) "Pro'ga o'tish" inline button. Contract: callback_data `pro:open` (Pro/Stars agent handles it). */
export function proUpsellKeyboard(lang: ReplyLang = "uz_latn"): Markup {
  return { inline_keyboard: [[mainBtn(PRO_LABEL[lang] ?? PRO_LABEL.uz_latn, PRO_OPEN_DATA)]] };
}

/**
 * Wiring point for the quota-denied reply: only a DAILY limit is converted by Pro (budget / disabled are service-wide
 * stops: no upsell). Pro/Stars may replace this body (e.g. hide the button for users who are already Pro).
 */
export function quotaDeniedKeyboard(
  reason: DenyReason,
  _intent: QuotaIntent,
  lang: ReplyLang = "uz_latn",
): Markup | undefined {
  return reason === "daily_limit" ? proUpsellKeyboard(lang) : undefined;
}
