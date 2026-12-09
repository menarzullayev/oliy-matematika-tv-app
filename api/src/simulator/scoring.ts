/**
 * Simulyator baholash — sof funksiyalar (test qilinadigan).
 * To'g'ri/xato EMAS — stat asosidagi baholash [docs/05-domain-model].
 */

// [O4] Ko'rsatkich/daraja yorliqlari i18n bo'lishi mumkin: eski seed'da oddiy string,
// yangi kontent'da {uz,ru,en,kk}. Server joriy tilda tanlab, klientga string beradi.
export type I18nText = string | Record<string, string>;

export function pickI18n(v: I18nText | undefined, lang: string): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  return v[lang] ?? v.uz ?? Object.values(v)[0] ?? "";
}

export interface StatDef {
  key: string;
  label?: I18nText;
  color?: string;
  initial: number;
}

export interface RankDef {
  min: number;
  name: I18nText;
  emoji?: string;
  desc?: I18nText;
}

/**
 * [psycho] Arxetip ta'rifi — `key` DOMINANT trait kalitiga mos keladi.
 * Natija BALL emas, profil ("to'g'ri javob yo'q"). strengths/growth — ko'p qatorli matn.
 */
export interface ArchetypeDef {
  key: string;
  name: I18nText;
  emoji?: string;
  desc?: I18nText;
  strengths?: I18nText;
  growth?: I18nText;
}

export type StatMap = Record<string, number>;
export type StatEffects = Record<string, number>;

/** Boshlang'ich statlarni stat ta'riflaridan quradi ({key: initial}). */
export function initStats(stats: StatDef[]): StatMap {
  const out: StatMap = {};
  for (const s of stats) out[s.key] = s.initial ?? 0;
  return out;
}

/**
 * Tanlov effektlarini joriy statlarga qo'llaydi (delta qo'shish).
 * Faqat mavjud stat kalitlariga ta'sir qiladi — noma'lum kalit e'tiborsiz.
 */
export function applyEffects(current: StatMap, effects: StatEffects): StatMap {
  const out: StatMap = { ...current };
  for (const [key, delta] of Object.entries(effects)) {
    if (key in out && typeof delta === "number") {
      out[key] = out[key] + delta;
    }
  }
  return out;
}

/** Yakuniy ballni statlar yig'indisi sifatida hisoblaydi. */
export function computeScoreFromStats(stats: StatMap): number {
  return Object.values(stats).reduce((sum, v) => sum + (typeof v === "number" ? v : 0), 0);
}

/**
 * Balldan darajani (rank) aniqlaydi — eng yuqori `min` chegarasi ballдан kichik/teng bo'lganини tanlaydi.
 * Chegara topilmasa null qaytaradi.
 */
export function computeRank(score: number, ranks: RankDef[]): RankDef | null {
  const eligible = ranks.filter((r) => score >= r.min).sort((a, b) => b.min - a.min);
  return eligible[0] ?? null;
}

/**
 * [psycho] Dominant traitni topib mos arxetipni tanlaydi (argmax).
 * Teng bo'lsa arxetip TARTIBIDA birinchi mos keluvchi — deterministik (barqaror natija).
 * Mos arxetip topilmasa (noto'g'ri konfig) birinchisiga qaytadi; arxetip yo'q → null.
 */
export function computeArchetype(traits: StatMap, archetypes: ArchetypeDef[]): ArchetypeDef | null {
  if (archetypes.length === 0) return null;
  const entries = Object.entries(traits).filter(([, v]) => typeof v === "number");
  if (entries.length === 0) return archetypes[0];
  const max = Math.max(...entries.map(([, v]) => v));
  const topKeys = new Set(entries.filter(([, v]) => v === max).map(([k]) => k));
  return archetypes.find((a) => topKeys.has(a.key)) ?? archetypes[0];
}
