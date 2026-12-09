/**
 * Rasch-asosidagi baholash — sof funksiyalar (REQ-002 / FEAT-002).
 *
 * HALOL IZOH: Milliy Sertifikatning rasmiy ball formulasi ochiq emas. Bu modul
 *  (1) Rasch (1PL) modeli bo'yicha qobiliyat (theta) va xatoni hisoblaydi,
 *  (2) qiyinlik bo'yicha vaznlangan ball (0..maxScore) beradi — "qiyin savolga to'g'ri
 *      javob ko'proq ball beradi" (hamjamiyat kuzatuvi, EVID-014),
 *  (3) har natijaga oddiy tilda tushuntirish biriktiradi (FR2 invarianti: tushuntirish
 *      HECH QACHON bo'sh bo'lmaydi).
 * Daraja chegaralari (DEFAULT_BANDS) sozlanadigan; rasmiy manba bilan tekshirib tasdiqlash kerak.
 */

export interface RaschItem {
  id: string;
  /** logit qiyinlik: katta = qiyinroq */
  difficulty: number;
}

export interface RaschResponse {
  itemId: string;
  correct: boolean;
}

export interface Band {
  grade: string;
  /** shu daraja uchun minimal ball (shu qiymatning o'zi ham kiradi) */
  min: number;
}

/** Sozlanadigan chegaralar (75 ballik shkala). Rasmiy manbadan tasdiqlanishi kerak. */
export const DEFAULT_BANDS: Band[] = [
  { grade: "A+", min: 70 },
  { grade: "A", min: 65 },
  { grade: "B+", min: 60 },
  { grade: "B", min: 55 },
  { grade: "C+", min: 50 },
  { grade: "C", min: 46 },
];

export const DEFAULT_MAX_SCORE = 75;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const finite = (x: number, fallback = 0) => (Number.isFinite(x) ? x : fallback);

/** p-qiymatdan (to'g'ri javob ulushi) logit qiyinlik. Laplas tekislash — 0/1 chetlarda cheksizlik bo'lmasin. */
export function itemDifficulty(correct: number, total: number): number {
  const c = Math.max(0, finite(correct));
  const n = Math.max(0, finite(total));
  const p = (Math.min(c, n) + 1) / (n + 2);
  return Math.log((1 - p) / p);
}

/**
 * Savollarni kalibrlash: har savol uchun {correct,total} → difficulty, o'rtacha 0 ga markazlanadi.
 * total < minN bo'lsa savol kalibrlanmaydi (null) — kam ma'lumotdan qiyinlik o'ylab topilmaydi.
 */
export function calibrateItems(
  stats: Record<string, { correct: number; total: number }>,
  minN = 20,
): RaschItem[] {
  const raw = Object.entries(stats)
    .filter(([, s]) => finite(s.total) >= minN)
    .map(([id, s]) => ({ id, difficulty: itemDifficulty(s.correct, s.total) }));
  if (raw.length === 0) return [];
  const mean = raw.reduce((a, r) => a + r.difficulty, 0) / raw.length;
  return raw.map((r) => ({ id: r.id, difficulty: r.difficulty - mean }));
}

const p1 = (theta: number, b: number) => 1 / (1 + Math.exp(-(theta - b)));

export interface AbilityEstimate {
  theta: number;
  /** standart xato (logit) */
  se: number;
  rawCorrect: number;
  answered: number;
  /** ok | extreme_low | extreme_high | no_data */
  status: "ok" | "extreme_low" | "extreme_high" | "no_data";
}

/** Faqat kalibrlangan savollarga javoblar hisobga olinadi; takroriy javoblarda BIRINCHISI olinadi. */
function usable(items: RaschItem[], responses: RaschResponse[]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const seen = new Set<string>();
  const out: { b: number; x: 0 | 1; id: string }[] = [];
  for (const r of responses) {
    const it = byId.get(r.itemId);
    if (!it || seen.has(r.itemId)) continue;
    seen.add(r.itemId);
    out.push({ b: finite(it.difficulty), x: r.correct ? 1 : 0, id: r.itemId });
  }
  return out;
}

/** Rasch MLE (Nyuton–Rafson). To'liq/nol ball: ±0.5 tuzatish (standart amaliyot). */
export function estimateAbility(items: RaschItem[], responses: RaschResponse[]): AbilityEstimate {
  const u = usable(items, responses);
  const n = u.length;
  if (n === 0) return { theta: 0, se: Infinity, rawCorrect: 0, answered: 0, status: "no_data" };
  const raw = u.reduce((a, r) => a + r.x, 0);
  let target = raw;
  let status: AbilityEstimate["status"] = "ok";
  if (raw === 0) {
    target = 0.5;
    status = "extreme_low";
  } else if (raw === n) {
    target = n - 0.5;
    status = "extreme_high";
  }
  let theta = Math.log(target / (n - target));
  for (let it = 0; it < 50; it++) {
    let f = -target;
    let fp = 0;
    for (const r of u) {
      const p = p1(theta, r.b);
      f += p;
      fp += p * (1 - p);
    }
    if (fp < 1e-9) break;
    const step = clamp(f / fp, -2, 2);
    theta -= step;
    if (Math.abs(step) < 1e-8) break;
  }
  theta = clamp(finite(theta), -6, 6);
  let info = 0;
  for (const r of u) {
    const p = p1(theta, r.b);
    info += p * (1 - p);
  }
  const se = info > 1e-9 ? 1 / Math.sqrt(info) : Infinity;
  return { theta, se, rawCorrect: raw, answered: n, status };
}

/**
 * Qiyinlik bo'yicha vaznlangan ball: w_i = clamp(exp(k*b_i), 0.5, 2.5);
 * ball = max * Σ w_i x_i / Σ w_i  → [0, max]; hammasi to'g'ri = max, hech biri = 0.
 */
export function weightedScore(
  items: RaschItem[],
  responses: RaschResponse[],
  maxScore = DEFAULT_MAX_SCORE,
  k = 0.35,
): number {
  const u = usable(items, responses);
  if (u.length === 0) return 0;
  let num = 0;
  let den = 0;
  for (const r of u) {
    const w = clamp(Math.exp(k * r.b), 0.5, 2.5);
    den += w;
    num += w * r.x;
  }
  return den > 0 ? Math.round(((maxScore * num) / den) * 10) / 10 : 0;
}

/** Ball → daraja. Chegaradan past bo'lsa "—" (darajasiz). */
export function gradeFor(score: number, bands: Band[] = DEFAULT_BANDS): string {
  const sorted = [...bands].sort((a, b) => b.min - a.min);
  for (const b of sorted) if (score >= b.min) return b.grade;
  return "—";
}

export interface RaschExplanation {
  /** Bir jumlali xulosa (har doim bo'sh emas). */
  summary: string;
  /** Qadamma-qadam tushuntirish (har doim kamida 3 ta). */
  steps: string[];
  /** Keyingi darajaga yetish uchun yetishmayotgan ball (yoki null — eng yuqori daraja). */
  pointsToNextGrade: number | null;
  nextGrade: string | null;
  hardSolved: string[];
  easyMissed: string[];
}

export interface RaschResult {
  theta: number;
  se: number;
  score: number;
  grade: string;
  maxScore: number;
  rawCorrect: number;
  answered: number;
  explanation: RaschExplanation;
}

/** To'liq natija + tushuntirish (FR2). Tushuntirish matni o'zbek tilida. */
export function scoreAttempt(
  items: RaschItem[],
  responses: RaschResponse[],
  opts: { maxScore?: number; bands?: Band[] } = {},
): RaschResult {
  const maxScore = opts.maxScore ?? DEFAULT_MAX_SCORE;
  const bands = opts.bands ?? DEFAULT_BANDS;
  const est = estimateAbility(items, responses);
  const score = weightedScore(items, responses, maxScore);
  const grade = gradeFor(score, bands);

  const u = usable(items, responses);
  const hardSolved = u
    .filter((r) => r.x === 1)
    .sort((a, b) => b.b - a.b)
    .slice(0, 3)
    .map((r) => r.id);
  const easyMissed = u
    .filter((r) => r.x === 0)
    .sort((a, b) => a.b - b.b)
    .slice(0, 3)
    .map((r) => r.id);

  const asc = [...bands].sort((a, b) => a.min - b.min);
  const next = asc.find((b) => b.min > score) ?? null;
  const pointsToNextGrade = next ? Math.round((next.min - score) * 10) / 10 : null;

  const steps = [
    `Siz ${est.answered} ta savoldan ${est.rawCorrect} tasiga to'g'ri javob berdingiz.`,
    "Har savolning qiyinligi boshqa foydalanuvchilarning shu savolga javoblaridan hisoblanadi: ko'pchilik xato qilgan savol — qiyin.",
    "Qiyin savolga to'g'ri javob ko'proq ball beradi, oson savolga xato qilish esa ko'proq ball yo'qotadi.",
    `Shu sababli sizning ballingiz ${score} / ${maxScore} (daraja: ${grade}). Bu oddiy foiz emas, qiyinlik bo'yicha vaznlangan ball.`,
  ];
  if (est.status === "extreme_high")
    steps.push(
      "Barcha savolga to'g'ri javob berdingiz — qobiliyatingiz bu testning o'lchash chegarasidan yuqori bo'lishi mumkin.",
    );
  if (est.status === "extreme_low")
    steps.push(
      "Hech bir savolga to'g'ri javob bermadingiz — bu test sizning darajangizni aniq o'lchay olmadi.",
    );
  if (est.status === "no_data") steps.push("Hisoblash uchun yetarli kalibrlangan savol topilmadi.");

  const summary =
    pointsToNextGrade !== null && next
      ? `Ball: ${score} / ${maxScore} (${grade}). Keyingi daraja (${next.grade}) uchun yana ${pointsToNextGrade} ball kerak.`
      : `Ball: ${score} / ${maxScore} (${grade}).`;

  return {
    theta: est.theta,
    se: est.se,
    score,
    grade,
    maxScore,
    rawCorrect: est.rawCorrect,
    answered: est.answered,
    explanation: {
      summary,
      steps,
      pointsToNextGrade,
      nextGrade: next ? next.grade : null,
      hardSolved,
      easyMissed,
    },
  };
}
