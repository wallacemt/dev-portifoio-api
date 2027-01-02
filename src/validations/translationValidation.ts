import { z } from "zod";

/** Corpo vazio = tentar todas. Um campo sem o outro é erro, para não virar "todas" sem querer. */
export const translationRetrySchema = z
  .object({ entity: z.string().min(1).optional(), entityId: z.string().min(1).optional() })
  .strict()
  .refine(({ entity, entityId }) => Boolean(entity) === Boolean(entityId), "Informe entity e entityId juntos");
