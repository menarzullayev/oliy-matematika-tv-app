/** Streak freeze and quest rules (UTC days). Pure: no framework, database or Prisma imports. */
export const DAY_MS = 24 * 3600_000;
export const utcDay = (d: Date) => d.toISOString().slice(0, 10);
export const startOfUtcDay = (d = new Date()) => {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
};

/** [№20] Haftada 1 bepul freeze; [№23] 7-kunlik quest seriyasi qo'shimcha beradi. */
export const WEEKLY_FREEZES = 1;
/** [№23] Progressiv mukofot: shuncha ketma-ket quest-kun → +1 bonus freeze. */
export const STREAK_REWARD_DAYS = 7;
