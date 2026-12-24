import { z } from 'zod';
import { SUPPORTED_LANGUAGES } from '../i18n';

export const REVIEW_RELATIONSHIPS = [
  'colleague',
  'client',
  'classmate',
  'other',
] as const;
export const REVIEW_ASPECTS = ['developer', 'person'] as const;
/** Xilogravura e papel que a pessoa escolhe para o próprio folheto. */
export const REVIEW_FIGURES = [
  'jangada',
  'sol',
  'cacto',
  'violino',
  'gato',
  'farol',
  'coqueiro',
  'peixe',
  'galo',
  'violao',
  'beijaflor',
  'cafe',
  'computador',
  'lua',
  'pipa',
] as const;
export const REVIEW_COLORS = [
  'amarelo',
  'rosa',
  'verde',
  'creme',
  'azul',
  'lilas',
] as const;
export const REVIEW_STATUS = ['pending', 'approved', 'rejected'] as const;

const HTTP_URL = /^https?:\/\//i;
// biome-ignore lint/suspicious/noControlCharactersInRegex: é exatamente o que se quer remover.
const CONTROL =
  /[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;

/** Tira caracteres de controle e de direção, que bagunçam a página de quem lê. */
const text = (min: number, max: number) =>
  z
    .string()
    .transform((value) =>
      value
        .replace(CONTROL, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    )
    .pipe(z.string().min(min).max(max));
const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (value ? value : null), schema.nullable());

export const reviewCreateSchema = z.object({
  name: text(2, 80),
  role: optional(text(1, 100)),
  relationship: z.enum(REVIEW_RELATIONSHIPS),
  aspect: z.enum(REVIEW_ASPECTS),
  message: text(20, 500),
  // Enfeite: um valor desconhecido não pode barrar o recado.
  figure: z.enum(REVIEW_FIGURES).nullable().catch(null),
  color: z.enum(REVIEW_COLORS).nullable().catch(null),
  link: optional(z.string().trim().url().max(300).regex(HTTP_URL)),
  language: z
    .enum(SUPPORTED_LANGUAGES as unknown as [string, ...string[]])
    .catch('pt'),
  consent: z.literal(true),
});

/** Consulta pública: página e filtros. */
export const reviewListSchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
  aspect: z.enum(REVIEW_ASPECTS).optional(),
  relationship: z.enum(REVIEW_RELATIONSHIPS).optional(),
  language: z.string().optional(),
});

export const reviewStatusSchema = z
  .object({ status: z.enum(REVIEW_STATUS) })
  .strict();
