import { z } from "zod";

const RANGE_KEYS = ["r1", "r2", "r3", "r4"] as const;
const amount = z.number().int().positive().max(100_000_000).nullable();

/** Quatro faixas r1..r4, contíguas e crescentes; abertas nas pontas (ADR-20). */
const ranges = z
  .array(z.object({ key: z.enum(RANGE_KEYS), min: amount, max: amount }).strict())
  .length(4, { message: "Informe exatamente quatro faixas" })
  .superRefine((items, ctx) => {
    items.forEach((range, index) => {
      const previousMax = index === 0 ? null : items[index - 1]?.max;
      const isLast = index === items.length - 1;
      const valid =
        range.key === RANGE_KEYS[index] &&
        range.min === previousMax &&
        (index === 0 || range.min !== null) &&
        (isLast ? range.max === null : range.max !== null && range.max > (range.min ?? 0));
      if (!valid) {
        ctx.addIssue({
          code: "custom",
          path: [index],
          message: "As faixas devem ser contíguas e crescentes, abertas só no início da primeira e no fim da última",
        });
      }
    });
  });

export const pricingSchema = z
  .object({
    budgetRanges: z.object({ BRL: ranges, USD: ranges }).strict(),
    sources: z.array(z.string().trim().url({ message: "Cada fonte deve ser uma URL válida" }).max(500)).max(10).optional(),
  })
  .strict();

export type PricingInput = z.infer<typeof pricingSchema>;
