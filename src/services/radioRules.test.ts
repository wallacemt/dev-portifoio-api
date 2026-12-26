import { describe, expect, it } from "@jest/globals";
import { isBroadcastMp3 } from "../utils/broadcastMp3";
import { songKey } from "../utils/songKey";
import { artistsIn, planSongs } from "./radioRules";
import { RadioService } from "./radioService";
import type { RadioCatalog, RadioTrack, radioStore } from "./radioStore";

const hash = (n: number) => n.toString(16).padStart(40, "0");
const song = (n: number, artist: string, title = `Música ${n}`) => ({ file: hash(n), title, artist });
const track = (title: string, artist: string): RadioTrack => ({ id: title, title, artist, bytes: 1, start: 0, addedAt: "" });

/** Quadros de 417 bytes com o cabeçalho da transmissão. */
function mp3(frames: number, mode = 0x40) {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, mode]);
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

describe("mesma música", () => {
  it("reconhece a grafia diferente, mas não a versão ao vivo", () => {
    const key = songKey({ title: "Brasa", artist: "Rachel Reis" });
    expect(songKey({ title: "BRASA (feat. Céu)", artist: "Rachel Reis, Céu" })).toBe(key);
    expect(songKey({ title: "Brasa - Remastered 2011", artist: "rachel reis" })).toBe(key);
    expect(songKey({ title: "Brasa (Ao Vivo)", artist: "Rachel Reis" })).not.toBe(key);
  });
});

describe("o que o agente envia", () => {
  const catalog: RadioCatalog = {
    onAir: true,
    tracks: [track("Brasa", "Rachel Reis")],
    rules: { artists: { djavan: { name: "Djavan", allowed: true }, xuxa: { name: "Xuxa", allowed: false } } },
  };

  it("não repete e respeita a escolha de artistas", () => {
    const songs = [
      song(1, "Rachel Reis", "Brasa"),
      ...[2, 3, 4].map((n) => song(n, "Rachel Reis")),
      ...[5, 6, 7, 8].map((n) => song(n, "Djavan")),
      song(9, "Xuxa"),
      song(10, "Desconhecido"),
      song(11, "Djavan", "Música 5"),
    ];
    const { send, skipped } = planSongs(catalog, songs);
    expect(send).toEqual([2, 3, 4, 5, 6, 7, 8].map(hash));
    expect(skipped).toEqual({ repeated: 2, pending: 1, blocked: 1, removed: 0 });
    expect(artistsIn(songs).djavan).toEqual({ name: "Djavan", songs: 5 });
  });

  it("só aceita o formato da transmissão", () => {
    expect(isBroadcastMp3(mp3(500))).toBe(true);
    expect(isBroadcastMp3(mp3(500, 0xc0))).toBe(false);
    expect(isBroadcastMp3(mp3(500).subarray(0, -1))).toBe(false);
    expect(isBroadcastMp3(mp3(5000))).toBe(false);
  });
});

describe("token e envio do agente", () => {
  it("vale só o último token, e o envio passa pelas regras", async () => {
    let catalog: RadioCatalog = { onAir: false, tracks: [track("Brasa", "Rachel Reis")] };
    const audio: string[] = [];
    const service = new RadioService({
      readCatalog: async () => structuredClone(catalog),
      writeCatalog: async (next) => void (catalog = next),
      writeAudio: async (id) => void audio.push(id),
      deleteAudio: async () => {},
      readLibrary: async () => null,
      writeLibrary: async () => {},
    } as Partial<typeof radioStore> as typeof radioStore);

    const old = await service.createAgentToken();
    const token = await service.createAgentToken();
    expect(await service.isAgent(old)).toBe(false);
    expect(await service.isAgent(token)).toBe(true);
    expect(JSON.stringify(catalog)).not.toContain(token);

    const query = { title: "Nova", artist: "Rachel Reis", file: hash(1), start: "30" };
    await service.addFromAgent(query, mp3(500));
    expect(catalog.tracks).toHaveLength(2);
    expect(catalog.tracks[0]).toMatchObject({ source: "agent", file: hash(1) });
    await expect(service.addFromAgent(query, mp3(500))).rejects.toThrow("já está");
    await expect(service.addFromAgent({ ...query, file: hash(2), title: "X", artist: "Outro" }, mp3(500))).rejects.toThrow("não liberado");

    await service.revokeAgentToken();
    expect(await service.isAgent(token)).toBe(false);
    expect(audio).toHaveLength(1);
  });
});

describe("sincronização da pasta", () => {
  it("removida não volta, sumida espera a decisão do dono", async () => {
    let catalog: RadioCatalog = { onAir: false, tracks: [track("Brasa", "Rachel Reis"), track("Maresia", "Rachel Reis")] };
    let library: unknown = null;
    const deleted: string[] = [];
    const service = new RadioService({
      readCatalog: async () => structuredClone(catalog),
      writeCatalog: async (next) => void (catalog = next),
      deleteAudio: async (id) => void deleted.push(id),
      readLibrary: async () => library,
      writeLibrary: async (next) => void (library = next),
    } as Partial<typeof radioStore> as unknown as typeof radioStore);
    const songs = [song(1, "Rachel Reis", "Brasa"), song(2, "Rachel Reis", "Maresia")];

    await service.plan({ songs, present: songs.map(({ file }) => file) });
    expect((await service.sync()).missing).toEqual([]);
    // O arquivo de "Brasa" sai da pasta: nada é apagado sozinho.
    await service.plan({ songs: songs.slice(1), present: [hash(2)] });
    expect((await service.sync()).missing.map(({ title }) => title)).toEqual(["Brasa"]);
    expect(catalog.tracks).toHaveLength(2);
    await service.resolveMissing({ ids: ["Maresia"], action: "remove" });
    expect(catalog.tracks).toHaveLength(2);
    await service.resolveMissing({ ids: ["Brasa"], action: "keep" });
    expect((await service.sync()).missing).toEqual([]);
    expect(catalog.tracks).toHaveLength(2);

    await service.remove("Maresia");
    expect(await service.plan({ songs, present: [hash(2)] })).toMatchObject({ send: [], skipped: { removed: 1, repeated: 1 } });
    const [gone] = (await service.sync()).removed;
    await service.restore({ keys: [gone?.key] });
    expect((await service.plan({ songs, present: [hash(2)] })).send).toEqual([hash(2)]);
    expect(deleted).toEqual(["Maresia"]);
  });
});
