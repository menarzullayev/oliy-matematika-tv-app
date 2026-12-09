import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

// HTTP boundary (0007 PR2a): request bodies are checked at runtime, not only typed. A zod message never
// leaves the API; the client gets one plain 400.
export const createRequestDto = z.object({
  tier: z.string(),
  ext: z.string().optional(),
  mime: z.string().optional(),
  base64: z.string().optional(),
  planCode: z.string().optional(),
  promoCode: z.string().optional(),
});

export const reviewDto = z.object({
  status: z.enum(["approved", "rejected"]),
  note: z.string().optional(),
});

export const settingsDto = z.object({
  cardNumber: z.string().optional(),
  cardHolder: z.string().optional(),
  instructions: z.string().optional(),
  priceStandart: z.number().optional(),
  pricePro: z.number().optional(),
});

/** The body as the schema's type, or 400. */
export function parseDto<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException("So'rov noto'g'ri");
  return r.data;
}
