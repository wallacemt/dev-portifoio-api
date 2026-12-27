import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { devDebugger } from "../utils/devDebugger";
import { BYTES_PER_SECOND } from "./trackCutter";

/** Falas gravadas, já no formato da transmissão: uma por arquivo, com o nome usado aqui. Em inglês, na pasta `en`. */
const CLIPS_DIR = join(process.cwd(), "assets/announcer");
export type Voice = "pt" | "en";
/** A mesma fala nos dois idiomas, com o mesmo tamanho: a programação é uma só. */
export type Talk = Record<Voice, Buffer>;
export const clipsDir = (voice: Voice) => (voice === "pt" ? CLIPS_DIR : join(CLIPS_DIR, voice));
/** Quadro de MP3 sem som, no formato da transmissão (128 kbps, 44,1 kHz, estéreo). */
const SILENT_FRAME = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(413)]);
const padded = (audio: Buffer, length: number) =>
  audio.length >= length ? audio : Buffer.concat([audio, Buffer.alloc(length - audio.length, SILENT_FRAME)]);
const MINUTE_MS = 60_000;
/** De quanto em quanto tempo ele diz a hora certa. Entre uma e outra vêm as outras falas. */
const TIME_CALL_MS = 25 * MINUTE_MS;
/** Uma fala só volta depois de outras tantas. */
const MEMORY = 12;
const FRIDAY = 5;
const SUNDAY = 0;

/** Os nomes das gravações de uma fala, em um idioma. */
type Script = (at: number, voice: Voice) => string[];
type Moment = { hour: number; minute: number; day: number };
const between = (from: number, to: number) => ({ hour }: Moment) => hour >= from && hour < to;

/** Os momentos em que uma fala pode tocar, no horário de Salvador. */
export const WHEN = {
  always: () => true,
  daytime: between(6, 18),
  early: between(5, 11),
  morning: between(6, 12),
  afternoon: between(12, 18),
  night: between(18, 24),
  dawn: between(0, 5),
  friday: ({ hour, day }: Moment) => day === FRIDAY && hour >= 12,
  sunday: ({ hour, day }: Moment) => day === SUNDAY && hour >= 7 && hour < 20,
} satisfies Record<string, (moment: Moment) => boolean>;
export type When = keyof typeof WHEN;

/** As falas que vêm com a API e quando cada uma faz sentido. */
export const LINE_TIMES: Record<string, When> = {
  sintonizado: "always",
  "mar-na-janela": "always",
  "aqui-e-o-byte": "always",
  "ainda-ta-ai": "always",
  "nome-de-gato": "always",
  "aumente-o-volume": "always",
  "obrigado-pela-companhia": "always",
  "ao-vivo": "always",
  "ta-programando": "always",
  "erro-no-codigo": "always",
  "projetos-do-wallace": "always",
  "recado-no-mural": "always",
  "abra-a-janela": "daytime",
  "sem-baratino": "always",
  "se-pique-nao": "always",
  "direto-do-estudio": "always",
  "bom-dia-barra": "morning",
  "bom-dia-cafe": "early",
  "boa-tarde-salvador": "afternoon",
  "boa-tarde-pausa": "afternoon",
  "boa-noite": "night",
  madrugada: "dawn",
  sextou: "friday",
  domingo: "sunday",
};
export const LINES: Record<string, (moment: Moment) => boolean> = Object.fromEntries(Object.entries(LINE_TIMES).map(([name, when]) => [name, WHEN[when]]));
/** A hora certa é montada: bipes, abertura, hora, minuto e, às vezes, uma despedida. */
export const PIPS = "bipes";
export const OPENINGS = ["hora-certa-1", "hora-certa-2", "hora-certa-3"];
export const CLOSINGS = ["volta-1", "volta-2", "volta-3"];
const two = (value: number) => String(value).padStart(2, "0");
export const hourClip = (hour: number) => `hora-${two(hour)}`;
export const minuteClip = (minute: number) => `minuto-${two(minute)}`;

/** Tudo o que precisa estar gravado. */
export const CLIP_NAMES = [
  ...Object.keys(LINES), PIPS, ...OPENINGS, ...CLOSINGS,
  ...Array.from({ length: 24 }, (_, hour) => hourClip(hour)),
  ...Array.from({ length: 60 }, (_, minute) => minuteClip(minute)),
];

const salvador = new Intl.DateTimeFormat("en-US", { timeZone: "America/Bahia", hourCycle: "h23", weekday: "short", hour: "numeric", minute: "numeric" });
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function salvadorMoment(at: number): Moment {
  const parts = Object.fromEntries(salvador.formatToParts(at).map(({ type, value }) => [type, value]));
  return { hour: Number(parts.hour), minute: Number(parts.minute), day: DAYS.indexOf(parts.weekday ?? "") };
}

export function readClips(dir = clipsDir("pt")): Map<string, Buffer> {
  try {
    const files = readdirSync(dir).filter((file) => file.endsWith(".mp3"));
    return new Map(files.map((file) => [file.slice(0, -4), readFileSync(join(dir, file))]));
  } catch (error) {
    devDebugger("Falas do locutor não encontradas: a rádio toca só músicas", error instanceof Error ? error.message : undefined, "warn");
    return new Map();
  }
}

/** O que o locutor tem para dizer. Os nomes são os das gravações. */
export interface Book {
  lines: { name: string; when: When }[];
  openings: string[];
  closings: string[];
  clips: (voice: Voice) => Map<string, Buffer>;
}

/** O Byte no microfone: escolhe o que dizer entre uma música e outra. */
export class Announcer {
  private readonly clips = new Map<Voice, Map<string, Buffer>>();
  private readonly recent: string[] = [];
  private lastTimeCall = Number.NEGATIVE_INFINITY;
  private book: Book;
  private readonly random: () => number;

  constructor(load: (voice: Voice) => Map<string, Buffer> = (voice) => readClips(clipsDir(voice)), random = Math.random) {
    this.book = { lines: Object.entries(LINE_TIMES).map(([name, when]) => ({ name, when })), openings: OPENINGS, closings: CLOSINGS, clips: load };
    this.random = random;
  }

  /** Troca o repertório sem tirar a rádio do ar: vale a partir da próxima fala. */
  use(book: Book) {
    this.book = book;
    this.clips.clear();
  }

  /** A próxima fala, para um ouvinte que vai escutá-la começar em `at`. Sem a gravação em inglês, vale a em português. */
  speak(at: number): Talk | null {
    const script = at - this.lastTimeCall >= TIME_CALL_MS ? this.timeCall(at) : this.line(at);
    const pt = script && this.record("pt", script(at, "pt"));
    if (!script || !pt) return null;
    const en = this.record("en", script(at, "en")) ?? pt;
    const length = Math.max(pt.length, en.length);
    return { pt: padded(pt, length), en: padded(en, length) };
  }

  private record(voice: Voice, names: string[]): Buffer | null {
    const clips = names.map((name) => this.clip(voice, name));
    return clips.every((clip) => clip !== undefined) ? Buffer.concat(clips as Buffer[]) : null;
  }

  private clip(voice: Voice, name: string) {
    let clips = this.clips.get(voice);
    if (!clips) {
      clips = this.book.clips(voice);
      this.clips.set(voice, clips);
    }
    return clips.get(name);
  }

  private pick<T>(options: T[]): T | undefined {
    return options[Math.floor(this.random() * options.length)];
  }

  /** Sorteia uma vez só; os dois idiomas dizem a mesma coisa. */
  private timeCall(at: number): Script {
    this.lastTimeCall = at;
    const opening = this.pick(this.book.openings);
    const start = opening ? [PIPS, opening] : [PIPS];
    const last = this.random() < 0.5 ? this.pick(this.book.closings) : undefined;
    const closing = last ? [last] : [];
    return (spokenAt, voice) => {
      // A hora vale para o instante em que é dita, depois dos bipes e da abertura.
      const lead = start.reduce((bytes, name) => bytes + (this.clip(voice, name)?.length ?? 0), 0);
      const { hour, minute } = salvadorMoment(spokenAt + (lead / BYTES_PER_SECOND) * 1000);
      return [...start, hourClip(hour), minuteClip(minute), ...closing];
    };
  }

  private line(at: number): Script | null {
    const moment = salvadorMoment(at);
    const allowed = this.book.lines.filter(({ when }) => WHEN[when](moment)).map(({ name }) => name);
    const fresh = allowed.filter((line) => !this.recent.includes(line));
    // Com poucas falas cadastradas, todas já foram ditas há pouco: vale repetir, menos a última.
    const others = allowed.filter((line) => line !== this.recent[this.recent.length - 1]);
    const name = this.pick(fresh.length ? fresh : others.length ? others : allowed);
    if (!name) return null;
    this.recent.push(name);
    if (this.recent.length > MEMORY) this.recent.shift();
    return () => [name];
  }
}
