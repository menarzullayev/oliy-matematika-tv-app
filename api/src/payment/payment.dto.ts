import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

// HTTP boundary (0007 PR2a): request bodies are checked at runtime, not only typed. A zod message never
// leaves the API; the client gets one plain 400. Optional fields accept null and mean "absent", as the
// services already treat them (`dto.x ?? undefined`). A missing tier becomes "" (the service then refuses
// it unless planCode is sent, which prices the request on the server).
const optStr = z
  .string()
  .nullish()
  .transform((v) => v ?? undefined);
const optNum = z
  .number()
  .nullish()
  .transform((v) => v ?? undefined);

export const createRequestDto = z
  .object({
    tier: z
      .string()
      .nullish()
      .transform((v) => v ?? ""),
    ext: optStr,
    mime: optStr,
    base64: optStr,
    planCode: optStr,
    promoCode: optStr,
  })
  .refine((d) => d.tier !== "" || Boolean(d.planCode), { error: "tier or planCode is required" });

export const reviewDto = z.object({
  status: z.enum(["approved", "rejected"]),
  note: optStr,
});

export const settingsDto = z.object({
  cardNumber: optStr,
  cardHolder: optStr,
  instructions: optStr,
  priceStandart: optNum,
  pricePro: optNum,
});

/** The body as the schema's type, or 400. */
export function parseDto<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException("So'rov noto'g'ri");
  return r.data;
}
