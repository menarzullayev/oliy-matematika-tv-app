/**
 * Live sessiya scheduler — sof funksiyalar (test qilinadigan) [MP-056].
 *
 * Jonli test `scheduledTime` bilan rejalashtiriladi. Cron (har daqiqa) shu
 * predikatlar orqali qaysi testni AKTIVLASHTIRISH va qaysi sessiyani
 * YAKUNLASH kerakligini aniqlaydi. Hech qanday DB/IO yo'q — sof, deterministik.
 */

/** Jonli test uchun scheduler-ga yetarli minimal ma'lumot. */
export interface SchedulableTest {
  scheduledTime: Date | null;
  isActive: boolean;
  isDeleted: boolean;
}

/**
 * Berilgan `now` da jonli test uchun sessiya AKTIVLASHTIRILISHI kerakmi?
 *
 * Shart:
 *  - test faol va o'chirilmagan,
 *  - `scheduledTime` mavjud va allaqachon yetgan (`scheduledTime <= now`),
 *  - lekin juda eski emas (`now - scheduledTime <= graceMs`) — cron o'chib qolgan
 *    kunlardagi eskirgan jadvallar bo'yicha sessiya ochib yubormaslik uchun.
 *
 * Idempotentlik chaqiruvchida (ochiq sessiya bo'lsa qayta ochmaydi) ta'minlanadi;
 * bu predikat faqat "vaqt keldi" oynasini aniqlaydi.
 */
export function shouldActivateNow(
  test: SchedulableTest,
  now: Date,
  graceMs = 15 * 60 * 1000, // 15 daqiqa "ochilish oynasi"
): boolean {
  if (!test.isActive || test.isDeleted) return false;
  if (!test.scheduledTime) return false;
  const delta = now.getTime() - test.scheduledTime.getTime();
  return delta >= 0 && delta <= graceMs;
}

/**
 * Faol sessiya YAKUNLANISHI kerakmi? Sessiya `startedAt`dan `durationMs` (test
 * vaqt chegarasi + kichik bufer) o'tgan bo'lsa yakunlanadi. `durationMs <= 0`
 * (vaqt chegarasi yo'q) bo'lsa avtomatik yakunlanmaydi (qo'lda tugatiladi).
 */
export function shouldFinishNow(startedAt: Date, now: Date, durationMs: number): boolean {
  if (durationMs <= 0) return false;
  return now.getTime() - startedAt.getTime() >= durationMs;
}
