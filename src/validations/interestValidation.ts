import { z } from "zod";
import { normalizeSpotifyEmbed } from "../utils/normalizeSpotifyEmbed";

export const INTEREST_CATEGORIES = ["music", "book", "game", "anime", "film", "series", "other"] as const;
export const INTEREST_STATUS = ["now", "favorite", "done"] as const;

const HTTP_URL = /^https?:\/\//i;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const clearable = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((value) => (value ? value : null), schema.nullable());

export const interestFields = z
  .object({
    category: z.enum(INTEREST_CATEGORIES, { errorMap: () => ({ message: "Categoria inválida" }) }),
    title: z.string({ required_error: "O título é obrigatório" }).trim().min(1, "O título é obrigatório").max(120),
    translateTitle: z.boolean().default(false),
    byline: clearable(z.string().trim().max(120)),
    note: clearable(z.string().trim().max(140, "A nota deve ter no máximo 140 caracteres")),
    status: clearable(z.enum(INTEREST_STATUS)),
    url: clearable(z.string().trim().url("Link inválido").max(500).regex(HTTP_URL, "Link inválido")),
    embedUrl: clearable(z.string().max(300)),
    active: z.boolean().default(true),
  })
  .strict();

/** O update valida o registro mesclado com o patch. */
export const interestSchema = interestFields.transform((data, ctx) => {
    if (!data.embedUrl) return data;
    const embedUrl = data.category === "music" ? normalizeSpotifyEmbed(data.embedUrl) : null;
    if (!embedUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["embedUrl"],
        message: "Use um link de playlist, álbum ou faixa do Spotify, só na categoria música",
      });
      return z.NEVER;
    }
    return { ...data, embedUrl };
  });

export const interestReorderSchema = z
  .object({ category: z.enum(INTEREST_CATEGORIES), ids: z.array(z.string().regex(OBJECT_ID)).min(1).max(200) })
  .strict();

export type InterestInput = z.infer<typeof interestSchema>;
