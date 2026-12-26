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
  const removedFiles = new Set((catalog.removed ?? []).flatMap(({ file }) => file ?? []));
  const removedKeys = new Set((catalog.removed ?? []).map(({ key }) => key));

  const send: string[] = [];
  const skipped = { repeated: 0, pending: 0, blocked: 0, removed: 0 };
  for (const song of songs) {
    const key = songKey(song);
    const status = statusOf(catalog, artistKey(song.artist));
    if (files.has(song.file) || keys.has(key)) skipped.repeated++;
    else if (removedFiles.has(song.file) || removedKeys.has(key)) skipped.removed++;
    else if (status !== "allowed") skipped[status]++;
    else {
      send.push(song.file);
      files.add(song.file);
      keys.add(key);
    }
  }
  return { send, skipped };
}

/** Liga cada música da rádio ao arquivo da pasta com o mesmo nome, para perceber quando ele sumir. */
export function linkFiles(catalog: RadioCatalog, songs: Song[], present: ReadonlySet<string>): RadioCatalog {
  const byKey = new Map(songs.map((song) => [songKey(song), song.file]));
  const tracks = catalog.tracks.map((track) => {
    if (track.file && present.has(track.file)) return track;
    const file = byKey.get(songKey(track));
    return file ? { ...track, file } : track;
  });
  return { ...catalog, tracks };
}

/** Vieram da pasta e não estão mais nela. Só o dono decide o que fazer com elas. */
export function missingFrom(catalog: RadioCatalog, present: readonly string[] | undefined) {
  if (!present) return [];
  const known = new Set(present);
  return catalog.tracks.filter(({ file }) => file && !known.has(file));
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
