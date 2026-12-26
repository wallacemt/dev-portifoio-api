import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { devDebugger } from "../utils/devDebugger";
import { BYTES_PER_SECOND } from "./trackCutter";

/** Falas gravadas, já no formato da transmissão: uma por arquivo, com o nome usado aqui. */
const CLIPS_DIR = join(process.cwd(), "assets/announcer");
const MINUTE_MS = 60_000;
/** De quanto em quanto tempo ele diz a hora certa. Entre uma e outra vêm as outras falas. */
const TIME_CALL_MS = 25 * MINUTE_MS;
/** Uma fala só volta depois de outras tantas. */
const MEMORY = 12;
const FRIDAY = 5;
const SUNDAY = 0;

type Moment = { hour: number; minute: number; day: number };
const always = () => true;
const between = (from: number, to: number) => ({ hour }: Moment) => hour >= from && hour < to;

/** Cada fala e quando ela faz sentido, no horário de Salvador. */
export const LINES: Record<string, (moment: Moment) => boolean> = {
  sintonizado: always,
  "mar-na-janela": always,
  "aqui-e-o-byte": always,
  "ainda-ta-ai": always,
  "nome-de-gato": always,
  "aumente-o-volume": always,
  "obrigado-pela-companhia": always,
  "ao-vivo": always,
  "ta-programando": always,
  "erro-no-codigo": always,
  "projetos-do-wallace": always,
  "recado-no-mural": always,
  "abra-a-janela": between(6, 18),
  "sem-baratino": always,
  "se-pique-nao": always,
  "direto-do-estudio": always,
  "bom-dia-barra": between(6, 12),
  "bom-dia-cafe": between(5, 11),
  "boa-tarde-salvador": between(12, 18),
  "boa-tarde-pausa": between(12, 18),
  "boa-noite": between(18, 24),
  madrugada: between(0, 5),
  sextou: ({ hour, day }) => day === FRIDAY && hour >= 12,
  domingo: ({ hour, day }) => day === SUNDAY && hour >= 7 && hour < 20,
};
/** A hora certa é montada: bipes, abertura, hora, minuto e, às vezes, uma despedida. */
const PIPS = "bipes";
const OPENINGS = ["hora-certa-1", "hora-certa-2", "hora-certa-3"];
const CLOSINGS = ["volta-1", "volta-2", "volta-3"];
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

export function readClips(dir = CLIPS_DIR): Map<string, Buffer> {
  try {
    const files = readdirSync(dir).filter((file) => file.endsWith(".mp3"));
    return new Map(files.map((file) => [file.slice(0, -4), readFileSync(join(dir, file))]));
  } catch (error) {
    devDebugger("Falas do locutor não encontradas: a rádio toca só músicas", error instanceof Error ? error.message : undefined, "warn");
    return new Map();
  }
}

/** O Byte no microfone: escolhe o que dizer entre uma música e outra. */
export class Announcer {
  private clips: Map<string, Buffer> | undefined;
  private readonly recent: string[] = [];
  private lastTimeCall = Number.NEGATIVE_INFINITY;
  private readonly load: () => Map<string, Buffer>;
  private readonly random: () => number;

  constructor(load: () => Map<string, Buffer> = readClips, random = Math.random) {
    this.load = load;
    this.random = random;
  }

  /** A próxima fala, para um ouvinte que vai escutá-la começar em `at`. */
  speak(at: number): Buffer | null {
    const names = at - this.lastTimeCall >= TIME_CALL_MS ? this.timeCall(at) : this.line(at);
    const clips = names?.map((name) => this.clip(name));
    return clips?.every((clip) => clip !== undefined) ? Buffer.concat(clips as Buffer[]) : null;
  }

  private clip(name: string) {
    this.clips ??= this.load();
    return this.clips.get(name);
  }

  private pick<T>(options: T[]): T | undefined {
    return options[Math.floor(this.random() * options.length)];
  }

  private timeCall(at: number): string[] {
    this.lastTimeCall = at;
    const start = [PIPS, this.pick(OPENINGS) as string];
    // A hora vale para o instante em que é dita, depois dos bipes e da abertura.
    const lead = start.reduce((bytes, name) => bytes + (this.clip(name)?.length ?? 0), 0);
    const { hour, minute } = salvadorMoment(at + (lead / BYTES_PER_SECOND) * 1000);
    return [...start, hourClip(hour), minuteClip(minute), ...(this.random() < 0.5 ? [this.pick(CLOSINGS) as string] : [])];
  }

  private line(at: number): string[] | null {
    const moment = salvadorMoment(at);
    const name = this.pick(Object.keys(LINES).filter((line) => LINES[line]?.(moment) && !this.recent.includes(line)));
    if (!name) return null;
    this.recent.push(name);
    if (this.recent.length > MEMORY) this.recent.shift();
    return [name];
  }
}
