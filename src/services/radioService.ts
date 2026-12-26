import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { z } from "zod";
import { Exception } from "../utils/exception";
import { radioOnAirSchema, radioTrackSchema, radioUploadSchema } from "../validations/radioValidation";
import { Announcer } from "./announcer";
import { type Listener, RadioStation } from "./radioStation";
import { isRadioConfigured, type RadioCatalog, radioStore } from "./radioStore";
import { BYTES_PER_SECOND, cutTrack } from "./trackCutter";

/** O processo abre até 1024 conexões na VPS; o resto fica para os outros pedidos. */
const MAX_LISTENERS = 500;
const MAX_PER_ADDRESS = 5;

const same = (a: { title: string; artist: string }, b: { title: string; artist: string }) =>
  `${a.title}|${a.artist}`.toLowerCase() === `${b.title}|${b.artist}`.toLowerCase();

function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data);
  if (!result.success) throw new Exception(result.error.issues[0]?.message ?? "Dados inválidos", 400);
  return result.data;
}

export class RadioService {
  private readonly store: typeof radioStore;
  private readonly station: RadioStation;
  private catalog: Promise<RadioCatalog> | undefined;
  private writing: Promise<unknown> = Promise.resolve();
  private readonly addresses = new Map<string, number>();

  constructor(store = radioStore, station = new RadioStation((id) => store.readAudio(id), Date.now, new Announcer())) {
    this.store = store;
    this.station = station;
  }

  /** O que o ouvinte está escutando agora. Sem armazém configurado, a rádio só está fora do ar. */
  async now() {
    if (this.store === radioStore && !isRadioConfigured()) return { onAir: false as const };
    await this.current();
    return this.station.now();
  }

  /** Liga o ouvinte à transmissão e devolve como desligá-lo. */
  async tuneIn(listener: Listener, address: string): Promise<() => void> {
    await this.current();
    if (!this.station.onAir) throw new Exception("off_air", 503);
    const open = this.addresses.get(address) ?? 0;
    if (this.station.audience >= MAX_LISTENERS || open >= MAX_PER_ADDRESS) throw new Exception("too_many_listeners", 503);
    this.addresses.set(address, open + 1);
    this.station.join(listener);
    let gone = false;
    return () => {
      if (gone) return;
      gone = true;
      this.station.leave(listener);
      const left = (this.addresses.get(address) ?? 1) - 1;
      if (left > 0) this.addresses.set(address, left);
      else this.addresses.delete(address);
    };
  }

  /** Lista do admin, sempre relida do armazém. */
  async list() {
    await this.writing;
    this.catalog = undefined;
    const { onAir, tracks } = await this.current();
    return {
      onAir,
      listeners: this.station.audience,
      now: this.station.now(),
      tracks: tracks.map(({ bytes, ...track }) => ({ ...track, seconds: Math.round(bytes / BYTES_PER_SECOND) })),
    };
  }

  async setOnAir(data: unknown) {
    const { onAir } = parse(radioOnAirSchema, data);
    await this.change((catalog) => {
      if (onAir && catalog.tracks.length === 0) throw new Exception("Adicione uma música antes de entrar no ar", 400);
      return { ...catalog, onAir };
    });
  }

  async add(data: unknown, file: Buffer) {
    const { start, ...credit } = parse(radioUploadSchema, data);
    if (!file.length) throw new Exception("Envie o arquivo da música", 400);
    const repeated = (catalog: RadioCatalog) => {
      if (catalog.tracks.some((track) => same(track, credit))) throw new Exception("Essa música já está na rádio", 409);
    };
    repeated(await this.current());
    const id = randomUUID();
    const path = join(tmpdir(), `radio-${id}`);
    try {
      await writeFile(path, file);
      const cut = await cutTrack(path, start);
      await this.store.writeAudio(id, cut.audio);
      const track = { id, ...credit, bytes: cut.audio.length, start: cut.start, addedAt: new Date().toISOString() };
      try {
        await this.change((catalog) => {
          repeated(catalog);
          return { ...catalog, tracks: [track, ...catalog.tracks] };
        });
      } catch (error) {
        await this.store.deleteAudio(id);
        throw error;
      }
      return track;
    } finally {
      await rm(path, { force: true });
    }
  }

  async update(id: string, data: unknown) {
    const credit = parse(radioTrackSchema, data);
    await this.change((catalog) => {
      this.find(catalog, id);
      return { ...catalog, tracks: catalog.tracks.map((track) => (track.id === id ? { ...track, ...credit } : track)) };
    });
  }

  async remove(id: string) {
    // Primeiro sai da lista: uma falha depois disso só deixa um arquivo sem uso.
    await this.change((catalog) => {
      this.find(catalog, id);
      return { ...catalog, tracks: catalog.tracks.filter((track) => track.id !== id) };
    });
    await this.store.deleteAudio(id);
  }

  async audio(id: string): Promise<Buffer> {
    this.find(await this.current(), id);
    return this.store.readAudio(id);
  }

  private find(catalog: RadioCatalog, id: string) {
    if (!catalog.tracks.some((track) => track.id === id)) throw new Exception("Música não encontrada", 404);
  }

  private current(): Promise<RadioCatalog> {
    this.catalog ??= this.store.readCatalog().then(
      (catalog) => {
        this.station.program(catalog.onAir, catalog.tracks);
        return catalog;
      },
      (error) => {
        this.catalog = undefined;
        throw error;
      },
    );
    return this.catalog;
  }

  /** Uma alteração por vez: a lista é um arquivo só. */
  private change(edit: (catalog: RadioCatalog) => RadioCatalog): Promise<void> {
    const next = this.writing.then(async () => {
      const catalog = edit(await this.store.readCatalog());
      await this.store.writeCatalog(catalog);
      this.catalog = Promise.resolve(catalog);
      this.station.program(catalog.onAir, catalog.tracks);
    });
    this.writing = next.catch(() => undefined);
    return next;
  }
}

/** Uma estação por processo: rotas públicas, admin e MCP falam com a mesma. */
export const radioService = new RadioService();
