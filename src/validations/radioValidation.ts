import { z } from "zod";
import { WHEN, type When } from "../services/announcer";

const title = z.string().trim().min(1, "Informe o título").max(120);
const artist = z.string().trim().min(1, "Informe o artista").max(160);

export const radioTrackSchema = z.object({ title, artist });
export const radioUploadSchema = radioTrackSchema.extend({
  /** Segundo em que o trecho começa; vazio escolhe sozinho. */
  start: z.preprocess((value) => (value === "" ? undefined : value), z.coerce.number().int().min(0).max(36_000).optional()),
});
export const radioOnAirSchema = z.object({ onAir: z.boolean() });

const file = z.string().regex(/^[a-f0-9]{40}$/, "Hash do arquivo inválido");
export const radioPlanSchema = z.object({
  folder: z.string().max(400).optional(),
  songs: z.array(z.object({ file, title, artist })).max(20_000),
  present: z.array(file).max(20_000).optional(),
});
export const radioMissingSchema = z.object({ ids: z.array(z.string()).min(1).max(5000), action: z.enum(["remove", "keep"]) });
export const radioRestoreSchema = z.object({ keys: z.array(z.string()).min(1).max(5000) });
export const radioAgentTrackSchema = radioTrackSchema.extend({ file, start: z.coerce.number().int().min(0).max(36_000) });
export const radioRulesSchema = z.object({ artists: z.array(z.object({ name: artist, allowed: z.boolean() })).max(5000) });

const speech = z.string().trim().max(400);
const clipText = z.object({
  textPt: speech.min(1, "Escreva a fala em português"),
  textEn: speech,
  when: z.enum(Object.keys(WHEN) as [When, ...When[]]),
});
/** Só as falas soltas e as que abrem e fecham a hora certa podem ser criadas. */
export const announcerCreateSchema = clipText.extend({ kind: z.enum(["line", "opening", "closing"]) });
export const announcerUpdateSchema = clipText;
export const announcerVoiceSchema = z.enum(["pt", "en"], { message: "Idioma inválido" });
