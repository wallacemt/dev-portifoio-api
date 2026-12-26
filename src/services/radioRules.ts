import { artistKey, mainArtist, songKey } from "../utils/songKey";
import type { RadioCatalog } from "./radioStore";

export interface Song {
  /** Hash do arquivo. */
  file: string;
  title: string;
  artist: string;
}

export type ArtistStatus = "allowed" | "blocked" | "pending";

/** Sem decisão do dono, só entra quem já toca na rádio. */
export function statusOf(catalog: RadioCatalog, key: string): ArtistStatus {
  const rule = catalog.rules?.artists[key];
  if (rule) return rule.allowed ? "allowed" : "blocked";
  return catalog.tracks.some((track) => artistKey(track.artist) === key) ? "allowed" : "pending";
}

/** Quais músicas da pasta o agente deve enviar, e por que as outras ficam. */
export function planSongs(catalog: RadioCatalog, songs: Song[]) {
  const files = new Set(catalog.tracks.flatMap(({ file }) => file ?? []));
  const keys = new Set(catalog.tracks.map(songKey));

  const send: string[] = [];
  const skipped = { repeated: 0, pending: 0, blocked: 0 };
  for (const song of songs) {
    const key = songKey(song);
    const status = statusOf(catalog, artistKey(song.artist));
    if (files.has(song.file) || keys.has(key)) skipped.repeated++;
    else if (status !== "allowed") skipped[status]++;
    else {
      send.push(song.file);
      files.add(song.file);
      keys.add(key);
    }
  }
  return { send, skipped };
}

/** Artistas da pasta, para o dono decidir no admin. */
export function artistsIn(songs: Song[]): Record<string, { name: string; songs: number }> {
  const artists: Record<string, { name: string; songs: number }> = {};
  for (const { artist } of songs) {
    const key = artistKey(artist);
    if (!key) continue;
    artists[key] ??= { name: mainArtist(artist), songs: 0 };
    artists[key].songs++;
  }
  return artists;
}
