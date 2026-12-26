import { z } from "zod";

const title = z.string().trim().min(1, "Informe o título").max(120);
const artist = z.string().trim().min(1, "Informe o artista").max(160);

export const radioTrackSchema = z.object({ title, artist });
export const radioUploadSchema = radioTrackSchema.extend({
  /** Segundo em que o trecho começa; vazio escolhe sozinho. */
  start: z.preprocess((value) => (value === "" ? undefined : value), z.coerce.number().int().min(0).max(36_000).optional()),
});
export const radioOnAirSchema = z.object({ onAir: z.boolean() });

const file = z.string().regex(/^[a-f0-9]{40}$/, "Hash do arquivo inválido");
export const radioPlanSchema = z.object({ songs: z.array(z.object({ file, title, artist })).max(20_000) });
export const radioAgentTrackSchema = radioTrackSchema.extend({ file, start: z.coerce.number().int().min(0).max(36_000) });
export const radioRulesSchema = z.object({ artists: z.array(z.object({ name: artist, allowed: z.boolean() })).max(5000) });
