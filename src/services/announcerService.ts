import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { announcerClip } from "@prisma/client";
import { prisma } from "../prisma/prismaClient";
import { devDebugger } from "../utils/devDebugger";
import { Exception } from "../utils/exception";
import { announcerCreateSchema, announcerUpdateSchema, announcerVoiceSchema } from "../validations/radioValidation";
import { Announcer, type Book, CLIP_NAMES, CLOSINGS, clipsDir, LINE_TIMES, OPENINGS, PIPS, readClips, type Voice, type When } from "./announcer";
import { SEED_TEXTS } from "./announcerSeed";
import { radioStore } from "./radioStore";
import { cutVoice } from "./trackCutter";

export type ClipKind = "line" | "opening" | "closing" | "pips" | "hour" | "minute";
export type ClipData = Pick<announcerClip, "name" | "kind" | "when" | "textPt" | "textEn" | "audioPt" | "audioEn">;

export interface ClipRepository {
  findAll(): Promise<announcerClip[]>;
  createMany(data: ClipData[]): Promise<unknown>;
  create(data: ClipData): Promise<announcerClip>;
  update(id: string, data: Partial<ClipData>): Promise<announcerClip>;
  delete(id: string): Promise<unknown>;
}

const repository: ClipRepository = {
  findAll: () => prisma.announcerClip.findMany({ orderBy: [{ createdAt: "asc" }, { name: "asc" }] }),
  createMany: (data) => prisma.announcerClip.createMany({ data }),
  create: (data) => prisma.announcerClip.create({ data }),
  update: (id, data) => prisma.announcerClip.update({ where: { id }, data }),
  delete: (id) => prisma.announcerClip.delete({ where: { id } }),
};

type Store = Pick<typeof radioStore, "readClip" | "writeClip" | "deleteClip">;

/** As que montam a hora certa: podem ser trocadas, nunca excluídas. */
const FIXED: ClipKind[] = ["pips", "hour", "minute"];
const OBJECT_ID = /^[a-f\d]{24}$/i;
const keyOf = (name: string, voice: Voice) => `announcer/${name}-${voice}-${randomUUID().slice(0, 8)}.mp3`;
const field = (voice: Voice) => (voice === "pt" ? "audioPt" : "audioEn") as "audioPt" | "audioEn";

function kindOf(name: string): ClipKind {
  if (name in LINE_TIMES) return "line";
  if (OPENINGS.includes(name)) return "opening";
  if (CLOSINGS.includes(name)) return "closing";
  if (name === PIPS) return "pips";
  return name.startsWith("hora-") ? "hour" : "minute";
}

/** O locutor da rádio: começa com as gravações da API e passa às do banco quando elas carregam. */
export const byte = new Announcer();

/** Falas do locutor: dados no banco, áudios no armazém das músicas. */
export class AnnouncerService {
  private readonly repository: ClipRepository;
  private readonly store: Store;
  private readonly announcer: Announcer;
  private readonly bundled: (voice: Voice) => Map<string, Buffer>;
  private seeding: Promise<void> | undefined;
  private refreshing: Promise<unknown> = Promise.resolve();
  /** Áudios já baixados, por chave: uma chave nunca muda de conteúdo. */
  private readonly audios = new Map<string, Buffer>();

  constructor(repo = repository, store: Store = radioStore, announcer = byte, bundled = (voice: Voice) => readClips(clipsDir(voice))) {
    this.repository = repo;
    this.store = store;
    this.announcer = announcer;
    this.bundled = bundled;
  }

  async list() {
    await this.seed();
    const clips = await this.repository.findAll();
    return clips.map(({ id, kind, when, textPt, textEn, audioPt, audioEn }) => ({ id, kind, when, textPt, textEn, hasPt: Boolean(audioPt), hasEn: Boolean(audioEn) }));
  }

  async create(data: unknown) {
    const clip = this.parse(announcerCreateSchema, data);
    await this.seed();
    const created = await this.repository.create({ ...clip, name: `fala-${randomUUID().slice(0, 12)}`, audioPt: null, audioEn: null });
    return { id: created.id };
  }

  async update(id: string, data: unknown) {
    const text = this.parse(announcerUpdateSchema, data);
    await this.find(id);
    await this.repository.update(id, text);
    await this.refresh();
  }

  /** Guarda o áudio novo antes de apagar o antigo: uma falha no meio deixa a fala como estava. */
  async setAudio(id: string, voice: unknown, file: Buffer) {
    const side = this.parse(announcerVoiceSchema, voice);
    if (!file.length) throw new Exception("Envie o arquivo da fala", 400);
    const clip = await this.find(id);
    const path = join(tmpdir(), `fala-${randomUUID()}`);
    let audio: Buffer;
    try {
      await writeFile(path, file);
      audio = await cutVoice(path);
    } finally {
      await rm(path, { force: true });
    }
    const key = keyOf(clip.name, side);
    await this.store.writeClip(key, audio);
    try {
      await this.repository.update(id, { [field(side)]: key });
    } catch (error) {
      await this.discard(key);
      throw error;
    }
    await this.discard(clip[field(side)]);
    await this.refresh();
  }

  async audio(id: string, voice: unknown): Promise<Buffer> {
    const key = (await this.find(id))[field(this.parse(announcerVoiceSchema, voice))];
    if (!key) throw new Exception("Essa fala ainda não tem áudio nesse idioma", 404);
    return this.store.readClip(key);
  }

  async remove(id: string) {
    const clip = await this.find(id);
    if (FIXED.includes(clip.kind as ClipKind)) throw new Exception("Essa gravação monta a hora certa: troque o áudio em vez de excluir", 400);
    await this.repository.delete(id);
    await this.discard(clip.audioPt);
    await this.discard(clip.audioEn);
    await this.refresh();
  }

  /** Leva ao locutor o que está no banco. Se algo falhar, ele segue com o que já tinha. */
  refresh(): Promise<void> {
    const next = this.refreshing.then(async () => {
      try {
        await this.seed();
        this.announcer.use(await this.book());
      } catch (error) {
        devDebugger("Não foi possível carregar as falas do locutor", error instanceof Error ? error.message : undefined, "warn");
      }
    });
    this.refreshing = next;
    return next;
  }

  private async book(): Promise<Book> {
    const clips = (await this.repository.findAll()).filter((clip) => clip.audioPt);
    const wanted = clips.flatMap((clip) => [clip.audioPt, clip.audioEn]).filter((key): key is string => Boolean(key));
    for (let at = 0; at < wanted.length; at += 10) {
      await Promise.all(
        wanted.slice(at, at + 10).map(async (key) => {
          if (!this.audios.has(key)) this.audios.set(key, await this.store.readClip(key));
        }),
      );
    }
    const keep = new Set(wanted);
    for (const key of this.audios.keys()) if (!keep.has(key)) this.audios.delete(key);
    const voices = (voice: Voice) =>
      new Map(clips.flatMap((clip): [string, Buffer][] => {
        const audio = this.audios.get(clip[field(voice)] ?? "");
        return audio ? [[clip.name, audio]] : [];
      }));
    const named = (kind: ClipKind) => clips.filter((clip) => clip.kind === kind).map(({ name }) => name);
    return {
      lines: clips.filter((clip) => clip.kind === "line").map(({ name, when }) => ({ name, when: when as When })),
      openings: named("opening"),
      closings: named("closing"),
      clips: voices,
    };
  }

  /** Na primeira vez, leva para o banco e o armazém as gravações que vêm com a API, sem reconverter. */
  private seed(): Promise<void> {
    this.seeding ??= (async () => {
      if ((await this.repository.findAll()).length) return;
      const files = { pt: this.bundled("pt"), en: this.bundled("en") };
      const clips: ClipData[] = [];
      for (const name of CLIP_NAMES) {
        const keys = { audioPt: null as string | null, audioEn: null as string | null };
        for (const voice of ["pt", "en"] as const) {
          const audio = files[voice].get(name);
          if (!audio) continue;
          const key = keyOf(name, voice);
          await this.store.writeClip(key, audio);
          keys[field(voice)] = key;
        }
        const text = SEED_TEXTS[name];
        clips.push({ name, kind: kindOf(name), when: LINE_TIMES[name] ?? "always", textPt: text?.pt ?? name, textEn: text?.en ?? "", ...keys });
      }
      // Tudo de uma vez: uma falha antes disso deixa o banco vazio, e a próxima tentativa recomeça.
      await this.repository.createMany(clips);
    })().catch((error) => {
      this.seeding = undefined;
      throw error;
    });
    return this.seeding;
  }

  private async find(id: string) {
    const clip = OBJECT_ID.test(id) ? (await this.repository.findAll()).find((item) => item.id === id) : undefined;
    if (!clip) throw new Exception("Fala não encontrada", 404);
    return clip;
  }

  private async discard(key: string | null) {
    if (key) await this.store.deleteClip(key).catch(() => devDebugger("Ficou no armazém um áudio sem uso", key, "warn"));
  }

  private parse<T>(schema: { safeParse(data: unknown): { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } }, data: unknown): T {
    const result = schema.safeParse(data);
    if (!result.success) throw new Exception(result.error.issues[0]?.message ?? "Dados inválidos", 400);
    return result.data;
  }
}

export const announcerService = new AnnouncerService();
