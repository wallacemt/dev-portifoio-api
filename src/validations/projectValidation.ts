import { z } from "zod";
import { originalCloudinary } from "../utils/cloudinaryTransform";
import { isValidYoutubeUrl } from "../utils/youtubeUrl";
import { clearable } from "./clearable";

const image = (message: string) => z.string().url({ message }).transform(originalCloudinary);
const MAX_VIDEOS = 5;
const HTTP_URL = /^https?:\/\//i;

export const projectSchema = z.object({
  title: z
    .string()
    .min(3, { message: "O título deve ter pelo menos 3 caracteres" })
    .max(50, { message: "O título deve ter no máximo 50 caracteres" }),
  description: z
    .string()
    .min(10, { message: "A descrição deve ter pelo menos 10 caracteres" })
    .max(500, { message: "A descrição deve ter no máximo 500 caracteres" }),
  techs: z
    .array(
      z
        .string()
        .min(2, { message: "A tecnologia deve ter pelo menos 2 caracteres" })
        .max(50, { message: "A tecnologia deve ter no máximo 50 caracteres" })
    )
    .min(1, { message: "O projeto deve ter pelo menos uma tecnologia" }),
  screenshots: z.array(image("A URL da imagem deve ser valida")),
  deployment: clearable(z.string().url({ message: "A URL do deploy deve ser valida" })),
  /** Página de apresentação, quando não é a mesma do deploy. Aparece na tela do computador do site. */
  landing: clearable(z.string().url({ message: "A URL da landing deve ser valida" }).regex(HTTP_URL, { message: "A URL da landing deve começar com http ou https" })),
  backend: clearable(z.string().url({ message: "A URL do backend deve ser valida" })),
  frontend: clearable(z.string().url({ message: "A URL do frontend deve ser valida" })),
  previewImage: image("A URL da imagem de preview deve ser valida"),
  logoUrl: clearable(image("A URL do logo deve ser valida")),
  stackName: clearable(z.string().trim().min(1, "Informe o nome da stack")).optional(),
  containerNames: z.array(z.string().trim().min(1, "Informe o nome do container")).optional(),
  healthUrl: clearable(z.string().trim().url("Informe uma URL de saúde válida").refine((value) => {
    if (!URL.canParse(value)) return false;
    const { protocol, username, password } = new URL(value);
    return (protocol === "http:" || protocol === "https:") && !username && !password;
  }, "A URL de saúde deve usar HTTP ou HTTPS sem credenciais")).optional(),
  videos: z
    .array(
      z.string().refine(isValidYoutubeUrl, {
        message: "A URL do vídeo deve ser um link válido do YouTube (watch, youtu.be, /embed/ ou /shorts/)",
      })
    )
    .max(MAX_VIDEOS, { message: `O projeto pode ter no máximo ${MAX_VIDEOS} vídeos` })
    .optional()
    .default([]),
  lastUpdate: z.date().default(() => new Date()),
  ownerId: z.string().min(1, { message: "o id do owner deve ser valido" }),

});
export const projectSchemaOptional = projectSchema.partial();

export const projectAttentionSchema = z.object({ ignore: z.boolean({ message: "Informe ignore como true ou false" }) });

export const projectFilterSchema = z.object({
  page: z
    .string()
    .optional()
    .transform((val) => Number.parseInt(val || "1", 10))
    .refine((val) => !Number.isNaN(val) && val > 0, {
      message: "Page deve ser um número positivo",
    }),

  limit: z
    .string()
    .optional()
    .transform((val) => Number.parseInt(val || "10", 10))
    .refine((val) => !Number.isNaN(val) && val > 0, {
      message: "Limit deve ser um número positivo",
    }),

  tech: z.string().optional(),
  activate: z
    .string()
    .optional(),

  orderBy: z.enum(["asc", "desc"]).optional().default("desc"),
  search: z.string().optional(),
});
