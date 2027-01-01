import { z } from 'zod';
import { originalCloudinary } from '../utils/cloudinaryTransform';

export const ownerSchema = z.object({
  name: z
    .string()
    .min(3, { message: 'O nome deve ter pelo menos 3 caracteres' })
    .max(50, { message: 'O nome deve ter no máximo 50 caracteres' }),

  email: z
    .string()
    .email({ message: 'O email deve ser válido' })
    .min(3, { message: 'O email deve ter pelo menos 3 caracteres' })
    .max(50, { message: 'O email deve ter no máximo 50 caracteres' }),

  password: z
    .string()
    .min(8, { message: 'A senha deve ter pelo menos 8 caracteres' })
    .max(50, { message: 'A senha deve ter no máximo 50 caracteres' }),

  avatar: z.string().transform(originalCloudinary).optional(),

  about: z
    .string()
    .min(10, { message: 'A descrição deve ter pelo menos 10 caracteres' })
    .max(500, { message: 'A descrição deve ter no máximo 500 caracteres' }),

  occupation: z
    .string()
    .min(3, { message: 'A ocupação deve ter pelo menos 3 caracteres' })
    .max(50, { message: 'A ocupação deve ter no máximo 50 caracteres' }),

  birthDate: z.date().refine((val) => val < new Date(), {
    message: 'A data de nascimento deve ser anterior à data atual',
  }).optional(),
});

const objectId = z.string().regex(/^[a-f\d]{24}$/i, { message: 'ID de projeto inválido' });

// `null` limpa o campo; ausente mantém o valor atual.
const heroSchema = z.object({
  tagline: z.string().trim().max(160, { message: 'A tagline deve ter no máximo 160 caracteres' }).nullable(),
  availability: z
    .object({
      status: z.enum(['available', 'limited', 'unavailable'], {
        message: 'Status de disponibilidade inválido',
      }),
      openTo: z.array(z.enum(['freelance', 'job'])).max(2).default([]),
      availableFrom: z.coerce.date().nullable().optional(),
    })
    .strict(),
  heroHighlight: z
    .object({
      before: z.string().trim().min(1, { message: 'Informe o valor inicial do destaque' }).max(30),
      after: z.string().trim().min(1, { message: 'Informe o valor final do destaque' }).max(30),
      projectId: objectId.nullable().optional(),
    })
    .strict()
    .nullable(),
  heroHighlightCaption: z
    .string()
    .trim()
    .max(120, { message: 'A legenda do destaque deve ter no máximo 120 caracteres' })
    .nullable(),
  manifesto: z.string().trim().max(200, { message: 'O manifesto deve ter no máximo 200 caracteres' }).nullable(),
  responseTimeHours: z
    .number()
    .int()
    .min(1, { message: 'O tempo de resposta mínimo é 1 hora' })
    .max(168, { message: 'O tempo de resposta máximo é 168 horas' }),
});

const cvLink = z.union([z.literal(''), z.string().url({ message: 'A URL do CV deve ser válida' })]).nullable();

// O service grava o resultado do parse, não o body: campo fora daqui
// (secretWord, aiModel, id…) nunca chega ao banco por esta rota.
export const ownerSchemaOptional = ownerSchema
  .extend({ cvLinkPT: cvLink, cvLinkEN: cvLink })
  .merge(heroSchema)
  .partial();
