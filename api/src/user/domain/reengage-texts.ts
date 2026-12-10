/** Re-engagement messages (uz, ru, en, kk) and deep-link targets. Pure. */
export type ReengageReason = "streak_risk" | "live_soon" | "review_due";

export const REENGAGE_TEXTS: Record<
  string,
  Record<ReengageReason, (p: Record<string, string>) => string>
> = {
  uz: {
    streak_risk: (p) =>
      `🔥 ${p.streak} kunlik seriyangiz bugun uzilishi mumkin. 1 ta test — va seriya saqlanadi!`,
    live_soon: (p) => `⚡️ "${p.name}" jonli testi 30 daqiqada boshlanadi. Qatnashasizmi?`,
    review_due: (p) => `📚 ${p.n} ta savol takrorlashga tayyor. 5 daqiqa — xotira mustahkamlanadi.`,
  },
  ru: {
    streak_risk: (p) =>
      `🔥 Ваша серия из ${p.streak} дней может прерваться сегодня. 1 тест — и серия сохранится!`,
    live_soon: (p) => `⚡️ Живой тест "${p.name}" начнётся через 30 минут. Участвуете?`,
    review_due: (p) => `📚 ${p.n} вопросов готовы к повторению. 5 минут — и память закрепится.`,
  },
  en: {
    streak_risk: (p) => `🔥 Your ${p.streak}-day streak may break today. One test keeps it alive!`,
    live_soon: (p) => `⚡️ Live test "${p.name}" starts in 30 minutes. Joining?`,
    review_due: (p) => `📚 ${p.n} questions are due for review. Five minutes locks them in.`,
  },
  kk: {
    streak_risk: (p) =>
      `🔥 ${p.streak} күндік топтамаңыз бүгін үзілуі мүмкін. 1 тест — топтама сақталады!`,
    live_soon: (p) => `⚡️ "${p.name}" тікелей тесті 30 минуттан кейін басталады. Қатысасыз ба?`,
    review_due: (p) => `📚 ${p.n} сұрақ қайталауға дайын. 5 минут — есте жақсы қалады.`,
  },
};
