/** Telegram foydalanuvchi ma'lumotini DB yozuviga aylantiruvchi sof funksiyalar (testlanadi). */
export interface TgUserLike {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  allows_write_to_pm?: boolean;
  photo_url?: string;
}

export interface TgExtras {
  chatType?: string;
  chatInstance?: string;
  startParam?: string;
}

const clip = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;

/** start_param: faqat xavfsiz belgilar (Telegram: A-Z a-z 0-9 _ -, max 64). */
export function cleanStartParam(v: unknown): string | null {
  return typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null;
}

export function fullNameOf(u: TgUserLike): string {
  return [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || "User";
}

/** Har ikkala kirish yo'lida (bot /start va Mini App login) yangilanadigan umumiy maydonlar. */
export function profileFields(u: TgUserLike) {
  return {
    fullName: fullNameOf(u),
    lastName: clip(u.last_name, 128),
    username: clip(u.username, 64),
    tgLanguage: clip(u.language_code, 16),
    ...(typeof u.is_premium === "boolean" ? { isPremium: u.is_premium } : {}),
    ...(typeof u.allows_write_to_pm === "boolean" ? { allowsWritePm: u.allows_write_to_pm } : {}),
    ...(clip(u.photo_url, 512) ? { photoUrl: clip(u.photo_url, 512) } : {}),
  };
}

export function extrasFields(e: TgExtras) {
  return {
    ...(clip(e.chatType, 32) ? { chatType: clip(e.chatType, 32) } : {}),
    ...(clip(e.chatInstance, 64) ? { chatInstance: clip(e.chatInstance, 64) } : {}),
  };
}
