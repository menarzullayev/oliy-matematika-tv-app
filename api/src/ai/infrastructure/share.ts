/**
 * [workstream F] Share helpers (pure, no I/O).
 *
 *  - shareButton(): "📤 Ulashish" url button (https://t.me/share/url?...) carrying the sharer's referral link.
 *  - withWatermark(): short "🤖 @<bot>" line, appended ONLY to guest-mode / shared copies (never to normal private solutions).
 *  - shareToStoryCaption(): caption + widget link for the Mini App `shareToStory` (no webapp changes here: the Mini App
 *    only has to pass `caption.text` and `caption.widgetLink` through).
 */
export const DEFAULT_BOT_USERNAME = "OliyMatematikaTVbot";
export const SHARE_TEXT =
  "Matematika masalalarini bir zumda yechib beradigan bot: Oliy Matematika TV 🤖";
export const SHARE_BUTTON_LABEL = "📤 Ulashish";
/** Telegram story captions are limited to 200 characters (2048 for Premium); we stay on the safe side. */
export const STORY_CAPTION_MAX = 200;

/** Bot username without "@" (env BOT_USERNAME, else the production bot). */
export function botHandle(raw?: string | null): string {
  const u = String(raw ?? "")
    .trim()
    .replace(/^@/, "");
  return /^[A-Za-z0-9_]{3,32}$/.test(u) ? u : DEFAULT_BOT_USERNAME;
}

export const watermarkLine = (handle?: string | null): string => `🤖 @${botHandle(handle)}`;

/** Appends the watermark once (idempotent). For guest-mode answers and other shared copies only. */
export function withWatermark(text: string, handle?: string | null): string {
  const line = watermarkLine(handle);
  const t = String(text ?? "").trimEnd();
  if (t.endsWith(line)) return t;
  return t ? `${t}\n\n${line}` : line;
}

/** `https://t.me/<bot>?start=ref_<userId>` */
export function referralLink(userId: string, handle?: string | null): string {
  return `https://t.me/${botHandle(handle)}?start=ref_${userId}`;
}

/** `https://t.me/share/url?url=<encoded referral link>&text=<encoded short text>` */
export function shareUrl(
  userId: string,
  handle?: string | null,
  text: string = SHARE_TEXT,
): string {
  return `https://t.me/share/url?url=${encodeURIComponent(referralLink(userId, handle))}&text=${encodeURIComponent(text)}`;
}

/** Url button (no callback_data: it never reaches the bot). */
export function shareButton(userId: string, handle?: string | null): { text: string; url: string } {
  return { text: SHARE_BUTTON_LABEL, url: shareUrl(userId, handle) };
}

/** Markdown / LaTeX solution -> one plain line of text (no HTML escaping: for captions). */
export function plainLine(md: string): string {
  const t = String(md ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\\(?:d|t)?frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)")
    .replace(/\\sqrt\{([^{}]*)\}/g, "√($1)")
    .replace(/\\cdot|\\times/g, "·")
    .replace(/\\(?:left|right|,|;|!|quad|qquad)/g, "")
    .replace(/\\([A-Za-z]+)/g, "$1")
    .replace(/[$*_`#>{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return t;
}

export interface StoryCaption {
  /** Caption text, at most STORY_CAPTION_MAX characters, ends with the watermark. */
  text: string;
  /** Widget link for the story (the sharer's referral link). */
  widgetLink: { url: string; name: string };
}

/** Caption for sharing a solution to a story: a trimmed first sentence + watermark; the referral link goes to the widget. */
export function shareToStoryCaption(
  solutionMd: string,
  userId: string,
  handle?: string | null,
): StoryCaption {
  const mark = watermarkLine(handle);
  const room = STORY_CAPTION_MAX - mark.length - 1;
  let body = plainLine(solutionMd);
  if (body.length > room) body = `${body.slice(0, Math.max(0, room - 1)).trimEnd()}…`;
  return {
    text: body ? `${body}\n${mark}` : mark,
    widgetLink: { url: referralLink(userId, handle), name: "Oliy Matematika TV" },
  };
}
