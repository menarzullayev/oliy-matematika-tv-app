/**
 * Soft-delete "global scope" [ADR-0014, MP-005].
 *
 * Kontent modellarida (`is_deleted`) o'chirilgan qatorlar odatiy o'qishlarda
 * KO'RINMASLIGI kerak. Loyihada bu ikki qatlamli:
 *   1) Har bir servis so'rovi `where: { isDeleted: false }` ni ANIQ uzatadi
 *      (barcha servislar audit qilingan — MP-096/MP-005).
 *   2) Qo'shimcha himoya sifatida quyidagi Prisma `$extends` query kengaytmasi
 *      `findMany/findFirst/findUnique/count` uchun kontent modellarida
 *      `isDeleted: false` ni AVTOMATIK qo'shadi (chaqiruvchi aniq `isDeleted`
 *      bermаган bo'lsa — admin "savat"/restore uchun override qoldiriladi).
 *
 * `applySoftDeleteWhere` — sof funksiya (unit-test qilinadi). Kengaytma shuni
 * ishlatadi, shuning uchun mantiq test bilan qamrab olinadi.
 */

/** Soft-delete (`isDeleted`) maydoniga ega kontent modellar. */
export const SOFT_DELETE_MODELS = new Set<string>([
  "Module",
  "Topic",
  "Test",
  "Question",
  "Option",
  "Simulator",
  "Situation",
  "Choice",
  "SimulatorModule",
  "Course",
  "Lesson",
  "MaterialModule",
  "MaterialTopic",
  "MaterialFile",
  "LiveTest",
  "Certificate",
]);

type WhereArgs = { where?: Record<string, unknown> } | undefined;

/**
 * `isDeleted: false` ni `where` ga qo'shadi — AGAR chaqiruvchi `isDeleted` ni
 * (yoki OR/NOT orqali) ANIQ bermаган bo'lsa. Sof funksiya, mutatsiya qilmaydi.
 */
export function applySoftDeleteWhere(args: WhereArgs): { where: Record<string, unknown> } {
  const where = { ...(args?.where ?? {}) } as Record<string, unknown>;
  const callerHandlesDeleted = "isDeleted" in where || "OR" in where || "NOT" in where;
  if (!callerHandlesDeleted) {
    where.isDeleted = false;
  }
  return { where };
}

/**
 * Prisma client `$extends` kengaytmasi. PrismaService buni ixtiyoriy qo'llashi
 * mumkin: `this.$extends(softDeleteExtension())`. Sof mantiq `applySoftDeleteWhere`da.
 */
export function softDeleteExtension() {
  const READ_OPS = new Set(["findMany", "findFirst", "findUnique", "count", "aggregate"]);
  return {
    name: "content-soft-delete",
    query: {
      $allModels: {
        async $allOperations({
          model,
          operation,
          args,
          query,
        }: {
          model: string;
          operation: string;
          args: unknown;
          query: (a: unknown) => Promise<unknown>;
        }) {
          if (READ_OPS.has(operation) && SOFT_DELETE_MODELS.has(model)) {
            const next = applySoftDeleteWhere(args as WhereArgs);
            return query({ ...(args as object), ...next });
          }
          return query(args);
        },
      },
    },
  };
}
