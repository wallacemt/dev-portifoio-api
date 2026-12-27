import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { z } from "zod";
import { devDebugger } from "../utils/devDebugger";
import { Exception } from "../utils/exception";
import { isBroadcastMp3 } from "../utils/broadcastMp3";
import { artistKey, songKey } from "../utils/songKey";
import { radioAgentTrackSchema, radioMissingSchema, radioOnAirSchema, radioPlanSchema, radioRestoreSchema, radioRulesSchema, radioTrackSchema, radioUploadSchema } from "../validations/radioValidation";
import { announcerService, byte } from "./announcerService";
import { artistsIn, linkFiles, missingFrom, planSongs, statusOf } from "./radioRules";
import { type Listener, RadioStation } from "./radioStation";
import { isRadioConfigured, type RadioCatalog, radioStore } from "./radioStore";
import { BYTES_PER_SECOND, cutTrack } from "./trackCutter";

/** O processo abre até 1024 conexões na VPS; o resto fica para os outros pedidos. */
const MAX_LISTENERS = 500;
const MAX_PER_ADDRESS = 5;
const FLUSH_MS = 60_000;
const USAGE_DAYS = 90;
const dayOf = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia" }).format(at);

const hashOf = (token: string) => createHash("sha256").update(token).digest();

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

  constructor(store = radioStore, station = new RadioStation((id) => store.readAudio(id), Date.now, byte)) {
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
      /** Quantas esperam decisão na aba da pasta. */
      missing: missingFrom(await this.current(), (await this.store.readLibrary?.())?.present).length,
      usage: await this.usage(tracks),
    };
  }

  /** Espaço ocupado pelos trechos e o que foi transmitido aos ouvintes (não conta o resto do site). */
  private async usage(tracks: RadioCatalog["tracks"]) {
    await this.flushUsage();
    const days = (await this.store.readUsage?.()) ?? {};
    const today = dayOf(Date.now());
    return {
      storedBytes: tracks.reduce((total, { bytes }) => total + bytes, 0),
      todayBytes: days[today] ?? 0,
      monthBytes: Object.entries(days).reduce((total, [day, bytes]) => (day.startsWith(today.slice(0, 7)) ? total + bytes : total), 0),
      nowBytesPerSecond: this.station.audience * BYTES_PER_SECOND,
    };
  }

  private flushing: Promise<void> = Promise.resolve();
  /** Soma ao dia de hoje o que saiu desde a última vez. Um reinício perde no máximo um minuto. */
  flushUsage(): Promise<void> {
    this.flushing = this.flushing.then(async () => {
      const sent = this.station.takeSent();
      if (!(sent && this.store.readUsage)) return;
      try {
        const days = await this.store.readUsage();
        const today = dayOf(Date.now());
        days[today] = (days[today] ?? 0) + sent;
        await this.store.writeUsage(Object.fromEntries(Object.entries(days).sort().slice(-USAGE_DAYS)));
      } catch {
        devDebugger("Não foi possível guardar o consumo da rádio", undefined, "warn");
      }
    });
    return this.flushing;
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
      if (catalog.tracks.some((track) => songKey(track) === songKey(credit))) throw new Exception("Essa música já está na rádio", 409);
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
          // Enviar pelo painel o que tinha sido removido desfaz a remoção.
          const removed = (catalog.removed ?? []).filter(({ key }) => key !== songKey(credit));
          return { ...catalog, removed, tracks: [track, ...catalog.tracks] };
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
      const gone = catalog.tracks.find((track) => track.id === id) as RadioCatalog["tracks"][number];
      const entry = { key: songKey(gone), title: gone.title, artist: gone.artist, file: gone.file, removedAt: new Date().toISOString() };
      const removed = [entry, ...(catalog.removed ?? []).filter(({ key }) => key !== entry.key)];
      return { ...catalog, removed, tracks: catalog.tracks.filter((track) => track.id !== id) };
    });
    await this.store.deleteAudio(id);
  }

  /** O que sumiu da pasta: tirar da rádio (volta se o arquivo voltar) ou manter e não perguntar mais. */
  async resolveMissing(data: unknown) {
    const { ids, action } = parse(radioMissingSchema, data);
    const picked = new Set(ids);
    const gone: string[] = [];
    await this.change((catalog) => {
      const missing = new Set(missingFrom(catalog, this.present).map(({ id }) => id).filter((id) => picked.has(id)));
      if (action === "keep") return { ...catalog, tracks: catalog.tracks.map((track) => (missing.has(track.id) ? { ...track, file: undefined } : track)) };
      gone.push(...missing);
      return { ...catalog, tracks: catalog.tracks.filter(({ id }) => !missing.has(id)) };
    }, async () => {
      this.present = (await this.store.readLibrary())?.present;
    });
    for (const id of gone) await this.store.deleteAudio(id);
  }

  /** Deixa o agente mandar de novo o que tinha sido removido. */
  async restore(data: unknown) {
    const { keys } = parse(radioRestoreSchema, data);
    await this.change((catalog) => ({ ...catalog, removed: (catalog.removed ?? []).filter(({ key }) => !keys.includes(key)) }));
  }

  /** O que o admin precisa para decidir: artistas, o que sumiu da pasta, o que foi removido e o token. */
  async sync() {
    await this.writing;
    const catalog = await this.current();
    const library = await this.store.readLibrary();
    const onRadio = artistsIn(catalog.tracks.map((track) => ({ ...track, file: "" })));
    const decided = Object.entries(catalog.rules?.artists ?? {});
    const keys = new Set([...Object.keys(library?.artists ?? {}), ...Object.keys(onRadio), ...decided.map(([key]) => key)]);
    return {
      scannedAt: library?.scannedAt ?? null,
      folder: library?.folder ?? null,
      missing: missingFrom(catalog, library?.present).map(({ id, title, artist }) => ({ id, title, artist })),
      removed: (catalog.removed ?? []).map(({ key, title, artist }) => ({ key, title, artist })),
      token: catalog.agent ? { createdAt: catalog.agent.createdAt, usedAt: catalog.agent.usedAt ?? null } : null,
      artists: [...keys]
        .map((key) => ({
          name: library?.artists[key]?.name ?? onRadio[key]?.name ?? catalog.rules?.artists[key]?.name ?? key,
          inFolder: library?.artists[key]?.songs ?? 0,
          onRadio: onRadio[key]?.songs ?? 0,
          status: statusOf(catalog, key),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    };
  }

  async setRules(data: unknown) {
    const { artists } = parse(radioRulesSchema, data);
    await this.change((catalog) => {
      const rules = { artists: { ...catalog.rules?.artists } };
      for (const { name, allowed } of artists) rules.artists[artistKey(name)] = { name, allowed };
      return { ...catalog, rules };
    });
  }

  /** Token novo para o agente; o anterior deixa de valer. Só aparece esta vez. */
  async createAgentToken(): Promise<string> {
    const token = `radio_${randomBytes(32).toString("base64url")}`;
    await this.change((catalog) => ({ ...catalog, agent: { hash: hashOf(token).toString("hex"), createdAt: new Date().toISOString() } }));
    return token;
  }

  async revokeAgentToken() {
    await this.change(({ agent: _revoked, ...catalog }) => catalog);
  }

  async isAgent(token: string): Promise<boolean> {
    const { agent } = await this.current();
    return Boolean(agent) && timingSafeEqual(hashOf(token), Buffer.from(agent?.hash ?? "", "hex"));
  }

  /** Recebe a lista da pasta e responde o que enviar. Guarda os artistas para o admin decidir. */
  async plan(data: unknown) {
    const { songs, folder, present } = parse(radioPlanSchema, data);
    await this.store.writeLibrary({ scannedAt: new Date().toISOString(), artists: artistsIn(songs), folder, present });
    await this.change((catalog) => {
      const linked = linkFiles(catalog, songs, new Set(present));
      return linked.agent ? { ...linked, agent: { ...linked.agent, usedAt: new Date().toISOString() } } : linked;
    });
    return planSongs(await this.current(), songs);
  }

  /** Trecho já cortado pelo agente. As regras valem de novo aqui: quem decide é a API. */
  async addFromAgent(data: unknown, audio: Buffer) {
    const { file, start, ...credit } = parse(radioAgentTrackSchema, data);
    if (!isBroadcastMp3(audio)) throw new Exception("O trecho não está no formato da transmissão", 400);
    const check = (catalog: RadioCatalog) => {
      const { send, skipped } = planSongs(catalog, [{ file, ...credit }]);
      if (send.length) return;
      const why = skipped.repeated ? "Essa música já está na rádio" : skipped.removed ? "Essa música foi removida da rádio" : "Artista não liberado";
      throw new Exception(why, 409);
    };
    check(await this.current());
    const id = randomUUID();
    await this.store.writeAudio(id, audio);
    const track = { id, ...credit, bytes: audio.length, start, addedAt: new Date().toISOString(), source: "agent" as const, file };
    try {
      await this.change((catalog) => {
        check(catalog);
        return { ...catalog, tracks: [track, ...catalog.tracks] };
      });
    } catch (error) {
      await this.store.deleteAudio(id);
      throw error;
    }
    return { id };
  }

  async audio(id: string): Promise<Buffer> {
    this.find(await this.current(), id);
    return this.store.readAudio(id);
  }

  private recalled: Promise<void> | undefined;
  /** Uma vez por processo: devolve à estação a memória e passa a guardá-la. Falhar aqui não tira a rádio do ar. */
  private recall(): Promise<void> {
    this.recalled ??= (async () => {
      this.station.remember((await this.store.readHistory?.()) ?? []);
      this.station.onPlayed = (recent) => {
        this.store.writeHistory?.(recent).catch(() => devDebugger("Não foi possível guardar o que a rádio tocou", undefined, "warn"));
      };
      setInterval(() => void this.flushUsage(), FLUSH_MS).unref();
      // Sem esperar: até as falas chegarem do banco, o locutor usa as que vêm com a API.
      if (this.store === radioStore) void announcerService.refresh();
    })().catch(() => {
      this.recalled = undefined;
    });
    return this.recalled;
  }

  private find(catalog: RadioCatalog, id: string) {
    if (!catalog.tracks.some((track) => track.id === id)) throw new Exception("Música não encontrada", 404);
  }

  private current(): Promise<RadioCatalog> {
    this.catalog ??= Promise.all([this.store.readCatalog(), this.recall()]).then(
      ([catalog]) => {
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
  private present: string[] | undefined;
  private change(edit: (catalog: RadioCatalog) => RadioCatalog, before?: () => Promise<void>): Promise<void> {
    const next = this.writing.then(async () => {
      await before?.();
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
