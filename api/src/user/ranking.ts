/**
 * Leaderboard, referral va profil-stat hisoblari — sof funksiyalar (test qilinadigan).
 */

export interface ScoreRow {
  userId: string;
  fullName?: string;
  totalScore: number;
}

/**
 * Foydalanuvchilarni umumiy ball bo'yicha kamayish tartibida saralaydi;
 * teng ballda userId bo'yicha barqaror. 1-indeksli `rank` qo'shadi.
 */
export function rankUsers<T extends ScoreRow>(rows: T[]): (T & { rank: number })[] {
  return [...rows]
    .sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
    })
    .map((row, i) => ({ ...row, rank: i + 1 }));
}

/**
 * Referral mukofoti (premium-kun). Har taklif qilingan do'st uchun `perReferral` kun;
 * `bonusEvery` tada'af bo'lganda `bonus` qo'shimcha kun (masalan har 5-chida).
 */
export function referralReward(count: number, perReferral = 3, bonusEvery = 5, bonus = 5): number {
  if (count <= 0) return 0;
  const base = count * perReferral;
  const bonuses = bonusEvery > 0 ? Math.floor(count / bonusEvery) * bonus : 0;
  return base + bonuses;
}

export interface AttemptStat {
  percentage: number;
  status: string;
}

/**
 * Profil statistikasi — yakunlangan urinishlar soni, o'rtacha va eng yaxshi foiz.
 */
export function profileStats(attempts: AttemptStat[]): {
  completed: number;
  avgPercent: number;
  bestPercent: number;
} {
  const done = attempts.filter((a) => a.status === "completed");
  if (done.length === 0) {
    return { completed: 0, avgPercent: 0, bestPercent: 0 };
  }
  const sum = done.reduce((s, a) => s + a.percentage, 0);
  const best = done.reduce((m, a) => (a.percentage > m ? a.percentage : m), 0);
  return {
    completed: done.length,
    avgPercent: Math.round(sum / done.length),
    bestPercent: best,
  };
}
