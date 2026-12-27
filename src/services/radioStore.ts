import { S3Client } from "bun";
import { env } from "../env";
import { Exception } from "../utils/exception";

export interface RadioTrack {
  id: string;
  title: string;
  artist: string;
  /** Tamanho do trecho em bytes. */
  bytes: number;
  /** Segundo da música original em que o trecho começa. */
  start: number;
  addedAt: string;
  /** Quem enviou; ausente é o painel. */
  source?: "agent";
  /** Hash do arquivo de origem, para o agente não enviar de novo. */
  file?: string;
}

export interface RadioCatalog {
  onAir: boolean;
  tracks: RadioTrack[];
  /** Escolhas do dono sobre o que o agente pode enviar. */
  rules?: { artists: Record<string, { name: string; allowed: boolean }> };
  /** Removidas pelo dono: o agente não manda de novo. */
  removed?: { key: string; title: string; artist: string; file?: string; removedAt: string }[];
  /** Token do agente: só o hash fica guardado. */
  agent?: { hash: string; createdAt: string; usedAt?: string };
}

/** O que o agente viu na pasta da última vez. */
export interface RadioLibrary {
  scannedAt: string;
  folder?: string;
  /** Hash de tudo que estava na pasta: o que veio dela e não está aqui sumiu. */
  present?: string[];
  artists: Record<string, { name: string; songs: number }>;
}

const CATALOG = "catalog.json";
/** O que já tocou, fora da lista: é gravado a cada música. */
const HISTORY = "history.json";
const LIBRARY = "library.json";
/** Bytes transmitidos por dia. */
const USAGE = "usage.json";
const audioKey = (id: string) => `tracks/${id}.mp3`;

export const isRadioConfigured = () => Boolean(env.RADIO_S3_ENDPOINT && env.RADIO_S3_ACCESS_KEY && env.RADIO_S3_SECRET_KEY);

let client: S3Client | undefined;
function store(): S3Client {
  if (!isRadioConfigured()) throw new Exception("unavailable", 503);
  client ??= new S3Client({
    endpoint: env.RADIO_S3_ENDPOINT,
    accessKeyId: env.RADIO_S3_ACCESS_KEY,
    secretAccessKey: env.RADIO_S3_SECRET_KEY,
    bucket: env.RADIO_S3_BUCKET,
    region: "garage",
  });
  return client;
}

/** Músicas da rádio: os trechos e a lista moram juntos no armazém de objetos. Das falas, só o áudio; os dados ficam no banco. */
export const radioStore = {
  async readCatalog(): Promise<RadioCatalog> {
    const file = store().file(CATALOG);
    return (await file.exists()) ? ((await file.json()) as RadioCatalog) : { onAir: false, tracks: [] };
  },
  async writeCatalog(catalog: RadioCatalog): Promise<void> {
    await store().write(CATALOG, JSON.stringify(catalog), { type: "application/json" });
  },
  async readHistory(): Promise<string[]> {
    const file = store().file(HISTORY);
    return (await file.exists()) ? ((await file.json()) as string[]) : [];
  },
  async writeHistory(recent: string[]): Promise<void> {
    await store().write(HISTORY, JSON.stringify(recent), { type: "application/json" });
  },
  async readLibrary(): Promise<RadioLibrary | null> {
    const file = store().file(LIBRARY);
    return (await file.exists()) ? ((await file.json()) as RadioLibrary) : null;
  },
  async writeLibrary(library: RadioLibrary): Promise<void> {
    await store().write(LIBRARY, JSON.stringify(library), { type: "application/json" });
  },
  async readUsage(): Promise<Record<string, number>> {
    const file = store().file(USAGE);
    return (await file.exists()) ? ((await file.json()) as Record<string, number>) : {};
  },
  async writeUsage(days: Record<string, number>): Promise<void> {
    await store().write(USAGE, JSON.stringify(days), { type: "application/json" });
  },
  async readAudio(id: string): Promise<Buffer> {
    return Buffer.from(await store().file(audioKey(id)).arrayBuffer());
  },
  async writeAudio(id: string, audio: Buffer): Promise<void> {
    await store().write(audioKey(id), audio, { type: "audio/mpeg" });
  },
  async deleteAudio(id: string): Promise<void> {
    await store().delete(audioKey(id));
  },
  /** Falas do locutor: a chave inteira fica no banco. */
  async readClip(key: string): Promise<Buffer> {
    return Buffer.from(await store().file(key).arrayBuffer());
  },
  async writeClip(key: string, audio: Buffer): Promise<void> {
    await store().write(key, audio, { type: "audio/mpeg" });
  },
  async deleteClip(key: string): Promise<void> {
    await store().delete(key);
  },
};
