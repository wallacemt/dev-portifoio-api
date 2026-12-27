import { describe, expect, it } from "@jest/globals";
import { Announcer, CLIP_NAMES, clipsDir, hourClip, LINES, minuteClip, readClips, salvadorMoment, type Talk, type Voice } from "./announcer";
import { RadioStation } from "./radioStation";
import type { RadioTrack } from "./radioStore";
import { BYTES_PER_SECOND } from "./trackCutter";

const MINUTE = 60_000;
/** Fala de mentira: dois segundos com o próprio nome escrito, para saber o que foi dito. */
const fake = () => new Map(CLIP_NAMES.map((name) => [name, Buffer.alloc(2 * BYTES_PER_SECOND, `[${name}]`)]));
const said = (talk: Talk | null, voice: Voice = "pt") => {
  const audio = talk?.[voice];
  const names: string[] = [];
  for (let at = 0; at < (audio?.length ?? 0); at += 2 * BYTES_PER_SECOND) names.push(audio?.subarray(at, at + 40).toString().match(/\[([^\]]+)\]/)?.[1] ?? "?");
  return names;
};
/** Sábado, 26 de dezembro de 2026, em Salvador (UTC-3). */
const at = (time: string) => Date.parse(`2026-12-26T${time}-03:00`);

describe("gravações", () => {
  it.each(["pt", "en"] as const)("todas existem em %s, no formato da transmissão", (voice) => {
    const clips = readClips(clipsDir(voice));
    expect([...clips.keys()].sort()).toEqual([...CLIP_NAMES].sort());
    for (const [name, audio] of clips) {
      // MPEG 1 camada 3, 128 kbps, 44,1 kHz, estéreo, sem cabeçalho antes do som.
      expect([name, audio[0], (audio[1] ?? 0) & 0xfe, (audio[2] ?? 0) & 0xfc, (audio[3] ?? 0) >> 6 !== 3]).toEqual([name, 0xff, 0xfa, 0x90, true]);
      expect(audio.length).toBeLessThan(10 * BYTES_PER_SECOND);
    }
  });

  it("sem as gravações, a rádio segue sem locutor", () => {
    expect(new Announcer(() => readClips("nao-existe")).speak(at("10:00:00"))).toBeNull();
  });
});

describe("hora certa", () => {
  it("diz a hora do instante em que é falada, no fuso de Salvador", () => {
    // Bipes e abertura levam 4 s: às 23:59:57 a fala já é meia-noite.
    expect(said(new Announcer(fake, () => 0.9).speak(at("23:59:57")))).toEqual(["bipes", "hora-certa-3", hourClip(0), minuteClip(0)]);
    expect(said(new Announcer(fake, () => 0).speak(at("15:07:10")))).toEqual(["bipes", "hora-certa-1", hourClip(15), minuteClip(7), "volta-1"]);
  });

  it("volta a cada 25 minutos ou mais; no meio, outras falas sem repetir", () => {
    const byte = new Announcer(fake);
    const talks = Array.from({ length: 60 }, (_, i) => said(byte.speak(at("06:00:00") + i * 10 * MINUTE)));
    talks.forEach((talk, i) => expect(talk[0] === "bipes").toBe(i % 3 === 0));
    const lines = talks.map(([name]) => name).filter((name) => name !== "bipes");
    lines.forEach((name, i) => expect(lines.slice(Math.max(0, i - 12), i)).not.toContain(name));
  });
});

describe("falas", () => {
  it("combinam com o horário e o dia", () => {
    const allowed = (time: number) => Object.keys(LINES).filter((name) => LINES[name]?.(salvadorMoment(time)));
    expect(allowed(at("08:00:00"))).toContain("bom-dia-barra");
    expect(allowed(at("08:00:00"))).not.toContain("boa-noite");
    expect(allowed(at("02:00:00"))).toContain("madrugada");
    expect(allowed(at("14:00:00"))).not.toContain("sextou");
    expect(allowed(at("14:00:00") - 24 * 60 * MINUTE)).toContain("sextou");
    expect(allowed(at("14:00:00") + 24 * 60 * MINUTE)).toContain("domingo");
  });
});

describe("inglês", () => {
  /** Em inglês, cada gravação dura um segundo a mais. */
  const both = (voice: Voice) => new Map(CLIP_NAMES.map((name) => [name, Buffer.alloc((voice === "en" ? 3 : 2) * BYTES_PER_SECOND, `[${voice}:${name}]`)]));

  it("diz a mesma fala nos dois idiomas, com o mesmo tamanho", () => {
    const talk = new Announcer(both, () => 0).speak(at("15:07:10")) as Talk;
    expect(talk.pt.length).toBe(talk.en.length);
    expect(talk.en.toString()).toContain("[en:hora-certa-1]");
    expect(talk.pt.toString()).toContain("[pt:hora-certa-1]");
    expect(talk.pt.toString()).not.toContain("[en:");
  });

  it("sem as gravações em inglês, todos ouvem em português", () => {
    const talk = new Announcer((voice) => (voice === "pt" ? fake() : new Map())).speak(at("10:00:00")) as Talk;
    expect(talk.en.equals(talk.pt)).toBe(true);
  });

  it("cada ouvinte recebe a fala no seu idioma e a mesma música", async () => {
    const time = { ms: at("09:00:00") };
    const station = new RadioStation(async () => Buffer.alloc(60 * BYTES_PER_SECOND, "music"), () => time.ms, new Announcer(both));
    station.program(true, [{ id: "a", title: "a", artist: "a", bytes: 60 * BYTES_PER_SECOND, start: 0, addedAt: "" }]);
    const heard = { pt: [] as Buffer[], en: [] as Buffer[] };
    for (const voice of ["pt", "en"] as const)
      station.join({ voice, write: (chunk) => void heard[voice].push(chunk), end: () => undefined, pending: () => 0 });
    for (let second = 0; second < 12 * 60; second++) {
      time.ms += 1000;
      await station.pump();
    }
    const [pt, en] = [Buffer.concat(heard.pt).toString("latin1"), Buffer.concat(heard.en).toString("latin1")];
    expect(pt.length).toBe(en.length);
    expect(pt).toContain("[pt:");
    expect(pt).not.toContain("[en:");
    expect(en).toContain("[en:");
    expect(en).not.toContain("[pt:");
    expect(en).toContain("music");
  });
});

describe("no ar", () => {
  const SECONDS = 120;
  const tracks = ["a", "b", "c"].map((id): RadioTrack => ({ id, title: id, artist: id, bytes: SECONDS * BYTES_PER_SECOND, start: 0, addedAt: "" }));

  it("entra só entre músicas, de 8 a 14 minutos ou pouco mais, e acerta a hora que o ouvinte escuta", async () => {
    const time = { ms: at("09:00:00") };
    const station = new RadioStation(async (id) => Buffer.alloc(SECONDS * BYTES_PER_SECOND, id), () => time.ms, new Announcer(fake));
    station.program(true, tracks);
    const heard: Buffer[] = [];
    const listener = { write: (chunk: Buffer) => void heard.push(chunk), end: () => undefined, pending: () => 0 };
    station.join(listener);
    const starts: number[] = [];
    let talking = false;
    for (let second = 0; second < 2 * 3600; second++) {
      time.ms += 1000;
      const now = station.now();
      if (!now.onAir) throw new Error("fora do ar");
      if (now.talking && !talking) starts.push(time.ms);
      if (now.talking) expect(now.track).toEqual({ id: "announcer", title: "Byte", artist: "Rádio Olavo" });
      expect(now.played.some(({ id }) => id === "announcer")).toBe(false);
      talking = now.talking;
      await station.pump();
    }
    station.leave(listener);
    const gaps = starts.slice(1).map((start, i) => (start - (starts[i] ?? 0)) / MINUTE);
    expect(starts.length).toBeGreaterThanOrEqual(7);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(8);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(16.5);

    // No som recebido, a hora falada é a do relógio de quem ouve.
    const stream = Buffer.concat(heard).toString("latin1");
    const calls = [...stream.matchAll(/(?:\[bipes\])+[\s\S]*?\[hora-(\d\d)\][\s\S]*?\[minuto-(\d\d)\]/g)];
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const call of calls) {
      const spokenAt = at("09:00:00") + 5000 + ((call.index + 4 * BYTES_PER_SECOND) / BYTES_PER_SECOND) * 1000;
      const { hour, minute } = salvadorMoment(spokenAt);
      expect([Number(call[1]), Number(call[2])]).toEqual([hour, minute]);
    }
  });

  it("refaz a fala quando a lista muda antes dela", () => {
    const time = { ms: at("09:00:00") };
    const station = new RadioStation(async () => Buffer.alloc(0), () => time.ms, new Announcer(fake));
    station.program(true, tracks);
    let talks = 0;
    let talking = false;
    for (let second = 0; second < 3600; second += 1) {
      time.ms += 1000;
      if (second % 7 === 0) station.program(true, tracks);
      const now = station.now();
      if (now.onAir && now.talking && !talking) talks++;
      talking = now.onAir && now.talking;
    }
    expect(talks).toBeGreaterThanOrEqual(3);
  });
});
