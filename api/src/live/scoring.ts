/**
 * Live + Duel baholash — sof funksiyalar (test qilinadigan).
 * Server-side scoring: is_correct hech qachon client'ga yuborilmaydi [docs/05-domain-model].
 */

/** Bitta to'g'ri javob uchun ball. Xato javob → 0. */
export function pointsForAnswer(isCorrect: boolean, basePoints: number): number {
  return isCorrect ? Math.max(0, Math.round(basePoints)) : 0;
}

/** Ishtirokchi ballini javobga qarab yangilaydi (delta qo'shish, manfiy bo'lmaydi). */
export function addScore(current: number, isCorrect: boolean, basePoints: number): number {
  return Math.max(0, current + pointsForAnswer(isCorrect, basePoints));
}

export interface LeaderRow {
  userId: string;
  score: number;
  isCompleted?: boolean;
}

/**
 * Leaderboard'ni ball bo'yicha kamayish tartibida saralaydi; teng ballda
 * tugatganlar oldinda (barqaror). `rank` (1-indeksli) qo'shadi.
 */
export function rankLeaderboard<T extends LeaderRow>(rows: T[]): (T & { rank: number })[] {
  return [...rows]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const ac = a.isCompleted ? 1 : 0;
      const bc = b.isCompleted ? 1 : 0;
      return bc - ac;
    })
    .map((row, i) => ({ ...row, rank: i + 1 }));
}

/**
 * Duel g'olibini aniqlaydi. Qaytadi: "user1" | "user2" | "draw".
 * user2 bot bo'lsa ham (score2) bir xil ishlaydi.
 */
export function duelWinner(score1: number, score2: number): "user1" | "user2" | "draw" {
  if (score1 > score2) return "user1";
  if (score2 > score1) return "user2";
  return "draw";
}

/**
 * Oddiy avto-bot ballini hisoblaydi — har savol uchun `botAccuracy` (0..1)
 * ehtimollik bilan to'g'ri deb hisoblanadi. Deterministik test uchun `rng`
 * kiritish mumkin (default Math.random).
 */
export function botScore(
  questionCount: number,
  basePoints: number,
  botAccuracy = 0.6,
  rng: () => number = Math.random,
): number {
  let score = 0;
  for (let i = 0; i < questionCount; i++) {
    if (rng() < botAccuracy) score += pointsForAnswer(true, basePoints);
  }
  return score;
}

// ───────────── Ko'p tanlovli (multi_select) baholash — REQ-004 / EVID-038 ─────────────
// EVID-038: raqobatchida "2+ variant tanlash ba'zan qayd etilmaydi". Yechim: tanlov YAGONA
// atomik yuboriladi (butun to'plam bitta so'rovda), server to'plamni to'liq solishtiradi.
// Qoida: to'liq mos kelsa — to'liq ball; bitta ham ortiqcha/yetishmagan bo'lsa — 0 (qisman ball yo'q).

export const MAX_SELECTION = 10;

export type SelectionResult =
  { valid: true; isCorrect: boolean; ids: string[] } | { valid: false; error: string };

/**
 * `submitted` — client yuborgan variant id(lar)i (string yoki string[]). Dublikatlar bitta deb
 * hisoblanadi (double-tap ikki marta sanalmaydi). Noma'lum id, bo'sh to'plam yoki
 * single_choice'ga 2+ variant — yaroqsiz (jimgina qisman ball EMAS).
 */
export function scoreSelection(
  questionType: string,
  submitted: unknown,
  options: ReadonlyArray<{ id: string; isCorrect: boolean }>,
): SelectionResult {
  const raw = Array.isArray(submitted) ? submitted : [submitted];
  if (raw.length === 0 || raw.length > MAX_SELECTION * 4)
    return { valid: false, error: "Variant tanlanmagan yoki juda ko'p" };
  if (!raw.every((x) => typeof x === "string" && x.length > 0 && x.length <= 64)) {
    return { valid: false, error: "Variant identifikatori noto'g'ri" };
  }
  const ids = [...new Set(raw as string[])].sort();
  if (ids.length > MAX_SELECTION) return { valid: false, error: "Juda ko'p variant" };
  const byId = new Map(options.map((o) => [o.id, o.isCorrect]));
  if (!ids.every((id) => byId.has(id))) return { valid: false, error: "Variant topilmadi" };
  const multi = questionType === "multi_select";
  if (!multi && ids.length !== 1)
    return { valid: false, error: "Bu savolda aynan bitta variant tanlanadi" };
  // single_choice: eski xatti-harakat (tanlangan variant to'g'rimi) saqlanadi.
  const correctIds = options
    .filter((o) => o.isCorrect)
    .map((o) => o.id)
    .sort();
  const isCorrect = multi
    ? correctIds.length > 0 &&
      ids.length === correctIds.length &&
      ids.every((id, i) => id === correctIds[i])
    : byId.get(ids[0]) === true;
  return { valid: true, isCorrect, ids };
}
