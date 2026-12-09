/**
 * Sertifikat kodi generatsiyasi — sof funksiyalar (test qilinadigan).
 * Format: `MP-XXXXXXXX` (8 ta ambiguous-siz belgi). Public verify kaliti.
 */
import { randomBytes } from "crypto";

/** Chalkash belgilarsiz alfavit (0/O, 1/I yo'q). */
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const PREFIX = "MP-";
const CODE_LEN = 8;

/** Kod format tekshiruvi (`MP-` + 8 ta ruxsat etilgan belgi). */
export function isValidCodeFormat(code: string): boolean {
  if (typeof code !== "string") return false;
  const re = new RegExp(`^MP-[${ALPHABET}]{${CODE_LEN}}$`);
  return re.test(code);
}

/**
 * Yangi sertifikat kodini yasaydi. `rng` deterministik test uchun kiritiladi
 * (default crypto.randomBytes asosidagi baytlar oqimi).
 */
export function generateCode(rng: () => number = defaultRng()): string {
  let body = "";
  for (let i = 0; i < CODE_LEN; i++) {
    const idx = Math.floor(rng() * ALPHABET.length) % ALPHABET.length;
    body += ALPHABET[idx];
  }
  return PREFIX + body;
}

/** crypto.randomBytes asosidagi 0..1 oqimi (har chaqiruvda yangi bayt). */
function defaultRng(): () => number {
  return () => randomBytes(1)[0] / 256;
}

/** Verify URL — public sahifa (webapp/bot orqali ochiladi). */
export function verifyUrl(code: string, base: string): string {
  const clean = base.replace(/\/+$/, "");
  return `${clean}/certificates/${encodeURIComponent(code)}/verify`;
}
