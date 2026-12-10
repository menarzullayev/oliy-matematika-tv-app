/**
 * Haftalik mukofot — sof funksiyalar (test qilinadigan). Ball formulasi va Toshkent
 * kalendar-hafta chegarasi. TZ-siz hisoblanadi (jail TZ buzuq — system TZ'ga tayanmaymiz).
 */

export const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000; // UTC+5

export interface WeekRange {
  start: Date; // Toshkent Dush 00:00 ning real UTC instanti
  end: Date; // Toshkent Yak 23:59:59.999 ning real UTC instanti
}

/**
 * Berilgan UTC vaqtni O'Z ICHIGA OLGAN Toshkent kalendar haftasi (Dush 00:00 – Yak 23:59:59.999).
 * System TZ ishlatmaydi — UTC arifmetikasi bilan UTC+5 devor-soatini modellaydi.
 */
export function tashkentWeek(atUtcMs: number): WeekRange {
  const local = atUtcMs + TASHKENT_OFFSET_MS; // Toshkent devor-soati (UTC maydonlari sifatida)
  const d = new Date(local);
  const dow = (d.getUTCDay() + 6) % 7; // Dushanba=0 .. Yakshanba=6
  const localMidnight =
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - dow * 86400000;
  const startUtc = localMidnight - TASHKENT_OFFSET_MS; // haqiqiy UTC'ga qaytaramiz
  const endUtc = startUtc + 7 * 86400000 - 1;
  return { start: new Date(startUtc), end: new Date(endUtc) };
}

/** Oldingi (tugagan) hafta — snapshot uchun. */
export function previousTashkentWeek(atUtcMs: number): WeekRange {
  const cur = tashkentWeek(atUtcMs);
  return tashkentWeek(cur.start.getTime() - 1);
}

export interface PrizeWeights {
  refWeight: number;
  testWeight: number;
  refCapWeekly: number;
  testCapWeekly: number;
}

/**
 * Aralash haftalik ball: faol referal (cap'langan) × refWeight + o'tgan test (cap'langan
 * ball) × testWeight. Referal ustun, test-grinding cap bilan cheklangan.
 */
export function blendedScore(
  refCount: number,
  testPasses: number,
  w: PrizeWeights,
): { score: number; refCapped: number; testPoints: number } {
  const refCapped = Math.min(Math.max(0, refCount), Math.max(0, w.refCapWeekly));
  const testPoints = Math.min(
    Math.max(0, testPasses) * Math.max(0, w.testWeight),
    Math.max(0, w.testCapWeekly),
  );
  const score = refCapped * Math.max(0, w.refWeight) + testPoints;
  return { score, refCapped, testPoints };
}
