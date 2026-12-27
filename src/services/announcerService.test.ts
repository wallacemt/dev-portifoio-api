import { describe, expect, it } from "@jest/globals";
import type { announcerClip } from "@prisma/client";
import { Announcer, CLIP_NAMES, type Voice } from "./announcer";
import { SEED_TEXTS } from "./announcerSeed";
import { AnnouncerService, type ClipRepository } from "./announcerService";

const bundled = (voice: Voice) => new Map(CLIP_NAMES.map((name) => [name, Buffer.from(`[${voice}:${name}]`)]));

function setup() {
  const rows: announcerClip[] = [];
  const files = new Map<string, Buffer>();
  const down = { store: false };
  let next = 0;
  const add = (data: Omit<announcerClip, "id" | "createdAt" | "updatedAt">) => {
    const row = { ...data, id: (++next).toString(16).padStart(24, "0"), createdAt: new Date(), updatedAt: new Date() };
    rows.push(row);
    return row;
  };
  const repository: ClipRepository = {
    findAll: async () => rows.map((row) => ({ ...row })),
    createMany: async (data) => data.map((item) => add(item as never)),
    create: async (data) => add(data as never),
    update: async (id, data) => Object.assign(rows.find((row) => row.id === id) as announcerClip, data),
    delete: async (id) => void rows.splice(rows.findIndex((row) => row.id === id), 1),
  };
  const store = {
    readClip: async (key: string) => files.get(key) as Buffer,
    writeClip: async (key: string, audio: Buffer) => {
      if (down.store) throw new Error("fora do ar");
      files.set(key, audio);
    },
    deleteClip: async (key: string) => void files.delete(key),
  };
  const announcer = new Announcer(bundled, () => 0);
  const service = () => new AnnouncerService(repository, store, announcer, bundled);
  return { rows, files, down, announcer, service };
}

describe("primeira vez", () => {
  it("leva ao banco e ao armazém todas as gravações, sem alterar o áudio e uma vez só", async () => {
    const { rows, files, service } = setup();
    const list = await service().list();
    expect(list).toHaveLength(CLIP_NAMES.length);
    expect(files.size).toBe(CLIP_NAMES.length * 2);
    const sintonizado = rows.find(({ name }) => name === "sintonizado") as announcerClip;
    expect(files.get(sintonizado.audioEn as string)?.toString()).toBe("[en:sintonizado]");
    await service().list();
    expect(rows).toHaveLength(CLIP_NAMES.length);
  });

  it("com o armazém fora do ar, nada é gravado pela metade e o locutor segue falando", async () => {
    const { rows, down, announcer, service } = setup();
    down.store = true;
    const clips = service();
    await clips.refresh();
    expect(rows).toHaveLength(0);
    expect(announcer.speak(Date.parse("2026-12-26T10:00:00-03:00"))?.pt.toString()).toContain("[pt:");
    down.store = false;
    await clips.refresh();
    expect(rows).toHaveLength(CLIP_NAMES.length);
  });

  it("toda gravação que vem com a API tem texto nos dois idiomas", () => {
    expect(CLIP_NAMES.filter((name) => !(SEED_TEXTS[name]?.pt && SEED_TEXTS[name]?.en))).toEqual([]);
  });
});

describe("painel", () => {
  const data = { kind: "line", textPt: "Fala nova", textEn: "", when: "always" };

  it("fala sem áudio não vai ao ar; excluída, leva os arquivos junto", async () => {
    const { rows, files, announcer, service } = setup();
    const clips = service();
    await clips.list();
    for (const row of rows.filter(({ kind }) => kind === "line")) await clips.remove(row.id);
    const { id } = await clips.create(data);
    await clips.refresh();
    const at = Date.parse("2026-12-26T10:00:00-03:00");
    announcer.speak(at); // hora certa
    expect(announcer.speak(at)).toBeNull();
    expect(files.size).toBe((CLIP_NAMES.length - 24) * 2);
    await clips.remove(id);
    expect(rows.some((row) => row.id === id)).toBe(false);
  });

  it("com uma fala só, ela se repete em vez de o locutor calar", async () => {
    const { rows, files, announcer, service } = setup();
    const clips = service();
    await clips.list();
    for (const row of rows.filter(({ kind, name }) => kind === "line" && name !== "ao-vivo")) await clips.remove(row.id);
    expect(files.size).toBeGreaterThan(0);
    const at = Date.parse("2026-12-26T10:00:00-03:00");
    announcer.speak(at);
    expect(announcer.speak(at)?.pt.toString()).toContain("[pt:ao-vivo]");
    expect(announcer.speak(at)?.pt.toString()).toContain("[pt:ao-vivo]");
  });

  it("não exclui o que monta a hora certa e recusa dados inválidos", async () => {
    const { rows, service } = setup();
    const clips = service();
    await clips.list();
    const hour = rows.find(({ name }) => name === "hora-03") as announcerClip;
    await expect(clips.remove(hour.id)).rejects.toThrow("troque o áudio");
    await expect(clips.create({ ...data, kind: "hour" })).rejects.toThrow();
    await expect(clips.create({ ...data, textPt: " " })).rejects.toThrow("português");
    await expect(clips.create({ ...data, when: "nunca" })).rejects.toThrow();
    await expect(clips.remove("abc")).rejects.toThrow("não encontrada");
  });
});
