/** Test and review rules and helpers. Pure: no framework, database or Prisma imports. */

/** [T11] Takrorlash zinapoyasi (kunlarda): stage → keyingi muddat. */
export const REVIEW_LADDER_DAYS = [1, 3, 7, 16];
/** [T11] Chiqish mezoni: TURLI kunlarda shuncha marta to'g'ri. */
export const REVIEW_GRADUATE_DAYS = 2;
/** [T14] Shuncha lapse'dan keyin savol leech — mexanik takror to'xtatiladi. */
export const LEECH_LAPSES = 3;
/** [T1] Deadline'dan keyingi tarmoq-kechikish uchun imtiyoz oynasi. */
export const DEADLINE_GRACE_MS = 30_000;
/** [T13] CBT (imtihon-sim) kind'lari: javob to'g'riligi YAKUNGACHA oshkor qilinmaydi. */
const CBT_KINDS = ["attestatsiya", "max20"];

export const isCbtKind = (kind: string): boolean => CBT_KINDS.includes(kind);

/** [T1] timeLimit>0 bo'lsa deadline; aks holda null. */
export function deadlineOf(startedAt: Date, timeLimit: number | null | undefined): Date | null {
  if (!timeLimit || timeLimit <= 0) return null;
  return new Date(startedAt.getTime() + timeLimit * 60_000);
}

/** [T8] Deterministik PRNG (mulberry32) — per-attempt seed bilan shuffle. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(arr: T[], rnd: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function metaSeed(meta: string | null): number | null {
  if (!meta) return null;
  try {
    const parsed = JSON.parse(meta) as { seed?: unknown };
    return typeof parsed.seed === "number" ? parsed.seed : null;
  } catch {
    return null;
  }
}

/** [T12] testId=null urinishlarda savol to'plami meta JSON'da saqlanadi. */
export function metaQuestionIds(meta: string | null): string[] {
  if (!meta) return [];
  try {
    const parsed = JSON.parse(meta) as { questionIds?: unknown };
    return Array.isArray(parsed.questionIds)
      ? parsed.questionIds.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

export function tr<T extends { lang: string }>(arr: T[], lang: string): T | undefined {
  return arr.find((x) => x.lang === lang) ?? arr.find((x) => x.lang === "uz") ?? arr[0];
}

/** [T11] Interleaving: savollarni topic bo'yicha round-robin aralashtirish. */
export function interleaveByTopic<T extends { topicId: string | null }>(items: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const it of items) {
    const k = it.topicId ?? "_";
    const g = groups.get(k) ?? [];
    g.push(it);
    groups.set(k, g);
  }
  if (groups.size <= 1) return items;
  const buckets = [...groups.values()];
  const out: T[] = [];
  for (let i = 0; out.length < items.length; i++) {
    for (const b of buckets) if (b[i]) out.push(b[i]);
  }
  return out;
}
