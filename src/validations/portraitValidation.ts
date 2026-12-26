import { z } from "zod";
import { originalCloudinary } from "../utils/cloudinaryTransform";

/** Fotos novas ficam no Cloudinary; as de fábrica, no próprio site. */
const PHOTO_URL = /^(https:\/\/res\.cloudinary\.com\/|\/landing\/retrato-[a-z]+\.jpg$)/;
const MAX_SIDE = 20_000;
const pixels = (min: number) => z.number().int().min(min).max(MAX_SIDE);

export const portraitFields = z
  .object({
    url: z.string({ required_error: "Envie a foto" }).max(500).regex(PHOTO_URL, "Envie a foto pelo painel ou por upload_image").transform(originalCloudinary),
    crop: z
      .object({ x: pixels(0), y: pixels(0), width: pixels(100), height: pixels(100) }, { invalid_type_error: "Recorte inválido" })
      .strict()
      .nullable()
      .default(null),
    alt: z.string({ required_error: "Descreva a foto" }).trim().min(5, "Descreva a foto em pelo menos 5 caracteres").max(200, "A descrição deve ter no máximo 200 caracteres"),
  })
  .strict();

export const portraitReorderSchema = z.object({ ids: z.array(z.string().regex(/^[a-f\d]{24}$/i)).min(1).max(50) }).strict();

export type PortraitInput = z.infer<typeof portraitFields>;
