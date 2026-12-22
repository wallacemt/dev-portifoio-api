import { z } from "zod";

export const EXPERIENCE_TYPES = ["freelance", "job", "internship", "volunteer", "project"] as const;
export const EXPERIENCE_MODALITIES = ["remote", "hybrid", "onsite"] as const;

const YEAR_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const month = (label: string) =>
  z.string({ required_error: `${label} é obrigatório` }).regex(YEAR_MONTH, `${label} deve estar no formato AAAA-MM`);
/** "" e null limpam o campo. */
const clearable = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((value) => (value ? value : null), schema.nullable());

export const experienceFields = z
  .object({
    type: z.enum(EXPERIENCE_TYPES, { errorMap: () => ({ message: "Tipo de experiência inválido" }) }),
    role: z.string().trim().min(2, "Cargo ou nome deve ter no mínimo 2 caracteres").max(120),
    org: clearable(z.string().trim().max(120)),
    orgUrl: clearable(z.string().trim().url("URL da organização inválida").max(300)),
    projectId: clearable(z.string().regex(/^[a-f\d]{24}$/i, "Projeto inválido")),
    modality: clearable(z.enum(EXPERIENCE_MODALITIES)),
    start: month("Início"),
    end: clearable(month("Fim")),
    description: z.string().trim().min(10, "Descrição deve ter no mínimo 10 caracteres").max(1000),
    highlights: z.array(z.string().trim().min(2, "Destaque muito curto").max(300)).max(12).default([]),
    techs: z.array(z.string().trim().toLowerCase().min(1).max(40)).max(40).default([]),
    active: z.boolean().default(true),
    featured: z.boolean().default(false),
  })
  .strict();

/** O update valida o registro mesclado com o patch. */
export const experienceSchema = experienceFields
  .refine((data) => data.type === "project" || Boolean(data.org), {
    path: ["org"],
    message: "Empresa ou cliente é obrigatório",
  })
  .refine((data) => !data.end || data.end >= data.start, { path: ["end"], message: "O fim não pode ser antes do início" });

export type ExperienceInput = z.infer<typeof experienceSchema>;
