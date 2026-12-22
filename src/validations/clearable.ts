import { z } from "zod";

/** "" e null limpam o campo; no update, campo ausente mantém o valor atual. */
export const clearable = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((value) => (value ? value : null), schema.nullable());
