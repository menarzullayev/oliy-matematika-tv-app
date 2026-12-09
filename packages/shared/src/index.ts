import { z } from "zod";

/** Qo'llab-quvvatlanadigan tillar (uz default, keyin ru/en → 100+) */
export const SUPPORTED_LANGS = ["uz", "ru", "en"] as const;
export type Lang = (typeof SUPPORTED_LANGS)[number];
export const DEFAULT_LANG: Lang = "uz";

/** Rollar (RBAC) */
export const ROLES = ["user", "admin", "superadmin"] as const;
export type Role = (typeof ROLES)[number];

/** Obuna darajalari */
export const TIERS = ["free", "standart", "pro"] as const;
export type Tier = (typeof TIERS)[number];

/** Auth: initData -> login */
export const LoginRequest = z.object({ initData: z.string().min(1) });
export type LoginRequest = z.infer<typeof LoginRequest>;

export const RefreshRequest = z.object({ refreshToken: z.string().min(1) });
export type RefreshRequest = z.infer<typeof RefreshRequest>;

export interface UserDto {
  id: string;
  telegramId: string;
  fullName: string;
  language: Lang;
  isPremium: boolean;
  role: Role;
}

export interface AuthResponse {
  user: UserDto;
  accessToken: string;
  refreshToken: string;
}

/** Standart API konvert: { status_code, data, message } */
export interface ApiEnvelope<T> {
  status_code: number;
  data: T;
  message: string;
}

// ─────────────── Premium / To'lov (M6) ───────────────
/** Sotib olinadigan tariflar (free bepul — sotilmaydi) [ADR-0007/0010]. */
export const PAID_TIERS = ["standart", "pro"] as const;
export type PaidTier = (typeof PAID_TIERS)[number];

/** To'lov usullari — hozir faqat P2P (qo'lda) [ADR-0020]. */
export const PAYMENT_METHODS = ["p2p"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** To'lov so'rovi holati. */
export const PAYMENT_STATUSES = ["pending", "approved", "rejected"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface TierInfo {
  tier: Tier;
  name: string;
  price: number; // so'm (free = 0)
  features: string[];
}

// ─────────────── Urinish turlari (TF-4) ───────────────
/**
 * O'rganish rejimlari: reyting, statistika, readiness, kunlik vazifa va
 * sertifikatga KIRMAYDI (halollik: mashq bilan ball shishirib bo'lmaydi).
 * Streak esa istalgan faoliyatni sanaydi.
 *
 * Bu invariant API va webapp'da bir xil bo'lishi SHART — shu sababli
 * ro'yxat shu yerda, yagona manbada turadi.
 */
export const PRACTICE_KINDS = ["practice", "mistakes", "review"] as const;
export type PracticeKind = (typeof PRACTICE_KINDS)[number];

export function isPracticeKind(kind: string | null | undefined): boolean {
  return (PRACTICE_KINDS as readonly string[]).includes(kind ?? "");
}

// ───────────── Matematik matn (LaTeX) ajratish — REQ-010 / DEF-007 ─────────────
/** Matnni oddiy bo'laklar va formulalar (`\( ... \)` inline, `\[ ... \]` display) ga ajratadi. */
export type MathSeg =
  { kind: "text"; value: string } | { kind: "math"; value: string; display: boolean };

export function splitMath(input: string): MathSeg[] {
  const out: MathSeg[] = [];
  if (typeof input !== "string" || input === "") return out;
  const re = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    if (m.index > last) out.push({ kind: "text", value: input.slice(last, m.index) });
    const display = m[2] !== undefined;
    out.push({ kind: "math", value: (display ? m[2] : m[1]).trim(), display });
    last = m.index + m[0].length;
  }
  if (last < input.length) out.push({ kind: "text", value: input.slice(last) });
  return out;
}
