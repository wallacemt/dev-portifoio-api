import { basename, extname } from "node:path";

export const AUDIO = new Set([".mp3", ".m4a", ".mp4", ".wav", ".flac", ".ogg", ".aac"]);
/** Acima disto é álbum em um arquivo só ou obra longa: um trecho só estragaria, então fica de fora. */
export const LONG_SECONDS = 15 * 60;

export const isAudio = (path: string) => AUDIO.has(extname(path).toLowerCase());

const TRACK_NUMBER = /^\d{1,3}\s*[-.)_]\s+/;
/** Sobras de vídeo, inclusive com o parêntese cortado no fim. */
const VIDEO_JUNK = /\s*[([][^()[\]]*\b(?:official|oficial|officiel|visualizer|clipe|audio|áudio|video|vídeo|lyrics?|prod)[^()[\]]*(?:[)\]]|$)/gi;

const clean = (text: string) => text.replace(VIDEO_JUNK, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim().replace(TRACK_NUMBER, "");

/**
 * Crédito: as tags; sem artista nelas, "Artista - Título" no título ou no nome do arquivo. Sem isso, a música
 * fica de fora: adivinhar pela pasta criaria artistas que não existem.
 */
export function creditFor(path: string, tags: { title?: string; artist?: string }): { title: string; artist: string } | null {
  const name = clean(tags.title || basename(path, extname(path)));
  const [first = "", ...rest] = name.split(" - ");
  const artist = clean(tags.artist || (rest.length ? first : ""));
  // O artista repetido na frente do título sai dele.
  const prefixed = rest.length > 0 && (!tags.artist || artist.toLowerCase().startsWith(first.toLowerCase()));
  const title = prefixed ? rest.join(" - ").trim() : name;
  return title && artist ? { title: title.slice(0, 120), artist: artist.slice(0, 160) } : null;
}
