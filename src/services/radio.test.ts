import { describe, expect, it } from "@jest/globals";
import { RadioService } from "./radioService";
import { type Listener, nextTrack, RadioStation } from "./radioStation";
import type { RadioCatalog, radioStore, RadioTrack } from "./radioStore";
import { songKey } from "../utils/songKey";
import { BYTES_PER_SECOND, bestStart, energyPerSecond } from "./trackCutter";

const SECONDS = 30;
const make = (id: string, artist = id): RadioTrack => ({ id, title: `Faixa ${id}`, artist, bytes: SECONDS * BYTES_PER_SECOND, start: 0, addedAt: "" });
/** Cada música é um byte repetido: dá para ver de quem é cada pedaço recebido. */
const audioOf = (id: string) => Buffer.alloc(SECONDS * BYTES_PER_SECOND, id.charCodeAt(0));

function setup(tracks: RadioTrack[], load = async (id: string) => audioOf(id)) {
  const time = { ms: 1_000_000 };
  const loaded: string[] = [];
  const station = new RadioStation(
    (id) => {
      loaded.push(id);
      return load(id);
    },
    () => time.ms
  );
  station.program(true, tracks);
  return { station, time, loaded };
}

function listen() {
  const state = { chunks: [] as Buffer[], ended: false, pending: 0 };
  const listener: Listener = { write: (chunk) => state.chunks.push(chunk), end: () => (state.ended = true), pending: () => state.pending };
  return { state, listener, heard: () => Buffer.concat(state.chunks) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("programação", () => {
  it("só repete depois de três quartos das outras, e não cola o mesmo artista", () => {
    const tracks = Array.from({ length: 20 }, (_, i) => make(`${i}`, i < 4 ? "Rachel Reis, Céu" : `Artista ${i}`));
    const recent: string[] = [];
    const order: RadioTrack[] = [];
    for (let i = 0; i < 400; i++) {
      const track = nextTrack(tracks, recent);
      recent.push(songKey(track));
      order.push(track);
    }
    expect(new Set(order.slice(0, 20).map(({ id }) => id)).size).toBe(20);
    for (const { id } of tracks) {
      const at = order.flatMap((track, i) => (track.id === id ? [i] : []));
      expect(Math.min(...at.slice(1).map((value, i) => value - (at[i] as number)))).toBeGreaterThanOrEqual(15);
    }
    expect(order.every((track, i) => !i || track.artist !== order[i - 1]?.artist)).toBe(true);
    expect(nextTrack([make("a")], [songKey(make("a"))]).id).toBe("a");
  });

  it("não troca a próxima quando o admin relê a lista", async () => {
    const tracks = Array.from({ length: 30 }, (_, i) => make(String.fromCharCode(65 + i)));
    const { station, time } = setup(tracks);
    // Perto do fim da primeira, a segunda já está programada.
    station.now();
    time.ms += 20_000;
    const before = station.now();
    station.program(true, [...tracks]);
    time.ms += 30_000;
    const control = station.now();
    for (let i = 0; i < 5; i++) station.program(true, [...tracks]);
    const after = station.now();
    if (!(before.onAir && control.onAir && after.onAir)) throw new Error("fora do ar");
    expect(control.track.id).not.toBe(before.track.id);
    expect(after.track.id).toBe(control.track.id);
    expect(after.played.map(({ id }) => id)).toEqual(control.played.map(({ id }) => id));
  });

  it("lembra o que tocou antes de reiniciar", () => {
    const { station } = setup(["a", "b", "c"].map((id) => make(id)));
    station.remember([songKey(make("a")), songKey(make("b"))]);
    const now = station.now();
    expect(now.onAir && now.track.id).toBe("c");
  });

  it("anda pelo relógio sem ouvintes, sem buscar nenhum áudio", () => {
    const { station, time, loaded } = setup(["a", "b", "c"].map((id) => make(id)));
    const first = station.now();
    time.ms += 40_000;
    const later = station.now();
    if (!(first.onAir && later.onAir)) throw new Error("fora do ar");
    expect(later.track.id).not.toBe(first.track.id);
    expect(later.elapsed).toBeCloseTo(5);
    expect(later.endsIn).toBeCloseTo(25);
    expect(later.played[0]?.id).toBe(first.track.id);
    expect(loaded).toEqual([]);
  });
});

describe("transmissão", () => {
  it("entrega o mesmo som a todos, no ritmo do relógio e sem buraco entre as músicas", async () => {
    const { station, time } = setup([make("a"), make("b")]);
    const early = listen();
    const late = listen();
    time.ms += 10_000;
    station.join(early.listener);
    await settle();
    expect(early.heard().length).toBe(5 * BYTES_PER_SECOND);
    time.ms += 12_000;
    await station.pump();
    station.join(late.listener);
    await settle();
    time.ms += 20_000;
    await station.pump();
    expect(early.heard().length).toBe(37 * BYTES_PER_SECOND);
    expect(late.heard().length).toBe(25 * BYTES_PER_SECOND);
    expect(station.now()).toMatchObject({ listeners: 2 });
    expect(station.takeSent()).toBe(early.heard().length + late.heard().length);
    expect(station.takeSent()).toBe(0);
    expect(early.heard().subarray(-late.heard().length).equals(late.heard())).toBe(true);
    expect(new Set(early.heard()).size).toBe(2);
    station.leave(early.listener);
    station.leave(late.listener);
  });

  it("corta a música removida, corrige o nome da que segue e encerra ao sair do ar", async () => {
    const { station, time } = setup([make("a"), make("b")]);
    const { listener, state } = listen();
    time.ms += 10_000;
    const before = station.now();
    if (!before.onAir) throw new Error("fora do ar");
    station.join(listener);
    await settle();
    const other = before.track.id === "a" ? "b" : "a";
    station.program(true, [{ ...make(other), title: "Nome novo" }]);
    time.ms += 6_000;
    expect(station.now()).toMatchObject({ track: { id: other, title: "Nome novo" } });
    station.program(false, [make(other)]);
    expect(state.ended).toBe(true);
    expect(station.audience).toBe(0);
    expect(station.now()).toEqual({ onAir: false });
  });

  it("pula a música sem arquivo e desliga quem parou de receber", async () => {
    const { station, time } = setup([make("a"), make("b")], async (id) => {
      if (id === "a") throw new Error("sumiu");
      return audioOf(id);
    });
    const { listener, state, heard } = listen();
    station.join(listener);
    for (let i = 0; i < 90; i++) {
      time.ms += 1000;
      await station.pump();
    }
    expect(new Set(heard())).toEqual(new Set(["b".charCodeAt(0)]));
    expect(heard().length).toBeGreaterThan(80 * BYTES_PER_SECOND);
    state.pending = 60 * BYTES_PER_SECOND;
    time.ms += 1000;
    await station.pump();
    expect(state.ended).toBe(true);
  });
});

describe("corte", () => {
  it("escolhe a parte mais intensa e começa em um respiro", () => {
    const energy: number[] = Array.from({ length: 200 }, (_, second) => (second >= 60 && second < 180 ? 0.5 : 0.1));
    energy[57] = 0.01;
    expect(bestStart(energy)).toBe(57);
    expect(bestStart(energy.slice(0, 90))).toBe(0);
  });

  it("mede a energia por segundo", () => {
    const pcm = Buffer.alloc(16_000);
    for (let i = 8000; i < 16_000; i += 2) pcm.writeInt16LE(16_384, i);
    expect(energyPerSecond(pcm)).toEqual([0, 0.5]);
  });
});

describe("lista", () => {
  function service(catalog: RadioCatalog) {
    const state = { catalog, deleted: [] as string[] };
    const store = {
      readCatalog: async () => state.catalog,
      writeCatalog: async (next: RadioCatalog) => {
        state.catalog = next;
      },
      readAudio: async (id: string) => audioOf(id),
      writeAudio: async () => undefined,
      deleteAudio: async (id: string) => {
        state.deleted.push(id);
      },
    } as unknown as typeof radioStore;
    return { state, radio: new RadioService(store) };
  }

  it("não entra no ar vazia; liga, corrige e remove", async () => {
    await expect(service({ onAir: false, tracks: [] }).radio.setOnAir({ onAir: true })).rejects.toMatchObject({ status: 400 });
    const { state, radio } = service({ onAir: false, tracks: [make("a"), make("b")] });
    expect(await radio.now()).toEqual({ onAir: false });
    await expect(radio.tuneIn(listen().listener, "1")).rejects.toMatchObject({ status: 503 });
    await Promise.all([radio.setOnAir({ onAir: true }), radio.update("a", { title: "Certo", artist: "X" }), radio.remove("b")]);
    expect(state).toMatchObject({ catalog: { onAir: true, tracks: [{ id: "a", title: "Certo" }] }, deleted: ["b"] });
    expect(await radio.now()).toMatchObject({ track: { title: "Certo" } });
    await expect(radio.remove("b")).rejects.toMatchObject({ status: 404 });
    await expect(radio.add({ title: "certo", artist: "x" }, Buffer.from("x"))).rejects.toMatchObject({ status: 409 });
    await expect(radio.add({ title: "", artist: "x" }, Buffer.from("x"))).rejects.toMatchObject({ status: 400 });
  });

  it("limita as conexões de um mesmo endereço e libera ao sair", async () => {
    const { radio } = service({ onAir: true, tracks: [make("a")] });
    const leaves = await Promise.all(Array.from({ length: 5 }, () => radio.tuneIn(listen().listener, "1")));
    await expect(radio.tuneIn(listen().listener, "1")).rejects.toMatchObject({ status: 503 });
    leaves[0]?.();
    leaves[0]?.();
    leaves.push(await radio.tuneIn(listen().listener, "1"));
    for (const leave of leaves) leave();
  });
});
