import { BadRequestException } from "@nestjs/common";

/**
 * Qat'iy whitelist (xavfsizlik checklist §2.1): ruxsat etilmagan maydon kelsa — XATO (jim
 * yutilmaydi). Mass-assignment (role/is_admin/...) oldini oladi. Namuna: menejelik/RASH himoyasi.
 * Faqat oddiy (plain) obyektlar qabul qilinadi; massiv/null/primitiv rad etiladi.
 */
export function strictBody<T extends string>(
  body: unknown,
  allowed: readonly T[],
): Partial<Record<T, unknown>> {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new BadRequestException("Tana (body) obyekt bo'lishi kerak");
  }
  const keys = Object.keys(body as Record<string, unknown>);
  const bad = keys.filter((k) => !(allowed as readonly string[]).includes(k));
  if (bad.length > 0) {
    throw new BadRequestException(`Ruxsat etilmagan maydon(lar): ${bad.join(", ")}`);
  }
  const out: Partial<Record<T, unknown>> = {};
  for (const k of allowed) {
    if (Object.prototype.hasOwnProperty.call(body, k))
      out[k] = (body as Record<string, unknown>)[k];
  }
  return out;
}

/** ISO sana satri/Date → Date; noto'g'ri bo'lsa BadRequest; null/undefined → null. */
export function optDate(v: unknown, field: string): Date | null {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(v as string);
  if (Number.isNaN(d.getTime())) throw new BadRequestException(`${field}: noto'g'ri sana`);
  return d;
}
