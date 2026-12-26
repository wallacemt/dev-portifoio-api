import type { Announcer } from "./announcer";
import { BYTES_PER_SECOND } from "./trackCutter";
import type { RadioTrack } from "./radioStore";

/** O ouvinte começa alguns segundos atrás da estação: é a folga que evita engasgos na rede. */
const BEHIND = 5 * BYTES_PER_SECOND;
const TICK_MS = 250;
const PRELOAD = 20 * BYTES_PER_SECOND;
const HISTORY = 16;
/** Minutos de música entre uma fala e outra do locutor; a primeira vem mais cedo. */
const TALK_EVERY = { min: 8, max: 14 };
const FIRST_TALK = { min: 3, max: 8 };
/** Quem acumula mais que isto parou de receber. */
const STUCK_BYTES = 40 * BYTES_PER_SECOND;

export interface Listener {
  write(chunk: Buffer): void;
  end(): void;
  /** Bytes que ainda não saíram para a rede. */
  pending(): number;
}

/** Como o locutor aparece no visor, no lugar do nome da música. */
const ANNOUNCER: RadioTrack = { id: "announcer", title: "Byte", artist: "Rádio Olavo", bytes: 0, start: 0, addedAt: "" };

/** Uma música (ou fala do locutor) na linha do tempo, com começo e fim em bytes desde que a estação ligou. */
interface Airing {
  track: RadioTrack;
  from: number;
  to: number;
  audio?: Promise<Buffer>;
  /** Fala do locutor, já pronta. */
  talk?: Buffer;
}

const mainArtist = ({ artist }: RadioTrack) => artist.split(/,|&/)[0]?.trim().toLowerCase();
const credit = ({ id, title, artist }: RadioTrack) => ({ id, title, artist });

const pause = ({ min, max }: { min: number; max: number }) => Math.round((min + Math.random() * (max - min)) * 60) * BYTES_PER_SECOND;

/** Embaralha todas para a próxima rodada, evitando o mesmo artista duas vezes seguidas. */
export function nextRound(tracks: RadioTrack[], last?: RadioTrack, random = Math.random): RadioTrack[] {
  const pool = [...tracks];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j] as RadioTrack, pool[i] as RadioTrack];
  }
  const round: RadioTrack[] = [];
  let previous = last;
  while (pool.length > 0) {
    const other = pool.findIndex((track) => !previous || mainArtist(track) !== mainArtist(previous));
    const fresh = other >= 0 ? other : pool.findIndex(({ id }) => id !== previous?.id);
    previous = pool.splice(Math.max(0, fresh), 1)[0] as RadioTrack;
    round.push(previous);
  }
  return round;
}

/**
 * Uma transmissão só para todo mundo. A programação anda pelo relógio, com ou sem ouvintes; o áudio só é
 * buscado no armazém enquanto alguém está ouvindo.
 */
export class RadioStation {
  private tracks: RadioTrack[] = [];
  private queue: RadioTrack[] = [];
  private airings: Airing[] = [];
  private startedAt = 0;
  /** Posição a partir da qual o locutor entra, assim que uma música terminar. */
  private talkAt = 0;
  private live = false;
  private pumping = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly cursors = new Map<Listener, number>();
  private readonly load: (id: string) => Promise<Buffer>;
  private readonly clock: () => number;
  private readonly announcer: Announcer | undefined;

  constructor(load: (id: string) => Promise<Buffer>, clock: () => number = Date.now, announcer?: Announcer) {
    this.load = load;
    this.clock = clock;
    this.announcer = announcer;
  }

  get onAir() {
    return this.live && this.tracks.length > 0;
  }

  get audience() {
    return this.cursors.size;
  }

  /** Aplica a lista do admin. A música removida sai do ar na hora; as outras seguem sem corte. */
  program(live: boolean, tracks: RadioTrack[]) {
    const wasOnAir = this.onAir;
    const before = new Set(this.tracks.map(({ id }) => id));
    this.live = live;
    this.tracks = tracks;
    if (!this.onAir) {
      for (const listener of this.cursors.keys()) listener.end();
      this.cursors.clear();
      this.airings = [];
      this.queue = [];
      return this.rest();
    }
    if (!wasOnAir) {
      this.startedAt = this.clock();
      this.talkAt = pause(FIRST_TALK);
      return;
    }
    const at = this.position();
    const known = new Map(tracks.map((track) => [track.id, track]));
    const ahead = this.airings.filter(({ from }) => from > at);
    const planned = [...ahead.filter(({ talk }) => !talk).map(({ track }) => track), ...this.queue];
    // A fala que ainda não começou é refeita no novo encaixe: a hora certa depende do instante.
    this.talkAt = ahead.find(({ talk }) => talk)?.from ?? this.talkAt;
    // A rodada continua de onde estava; música nova entra logo em seguida.
    this.queue = [
      ...tracks.filter(({ id }) => !before.has(id)),
      ...planned.flatMap(({ id }) => known.get(id) ?? []),
    ];
    this.airings = this.airings.filter(({ from }) => from <= at);
    const current = this.airings[this.airings.length - 1];
    if (current && !current.talk && !known.has(current.track.id)) current.to = Math.min(current.to, at);
    // Título corrigido no admin vale também para o que está tocando.
    for (const airing of this.airings) airing.track = known.get(airing.track.id) ?? airing.track;
  }

  now() {
    if (!this.onAir) return { onAir: false as const };
    this.schedule();
    const heard = Math.max(0, this.position() - BEHIND);
    const index = Math.max(0, this.airings.findIndex(({ to }) => heard < to));
    const { track, from, to, talk } = this.airings[index] as Airing;
    return {
      onAir: true as const,
      listeners: this.audience,
      track: credit(track),
      /** O locutor está falando: `track` traz o nome dele. */
      talking: Boolean(talk),
      /** Segundos até o ouvinte escutar a próxima. */
      endsIn: Math.max(0, (to - heard) / BYTES_PER_SECOND),
      elapsed: (heard - from) / BYTES_PER_SECOND,
      played: this.airings.slice(0, index).filter((airing) => !airing.talk).reverse().map((airing) => credit(airing.track)),
    };
  }

  join(listener: Listener) {
    this.cursors.set(listener, Math.max(0, this.position() - BEHIND));
    this.timer ??= setInterval(() => void this.pump(), TICK_MS);
    void this.pump();
  }

  leave(listener: Listener) {
    this.cursors.delete(listener);
    if (this.cursors.size === 0) this.rest();
  }

  /** Envia a cada ouvinte o que falta até agora. */
  async pump() {
    if (this.pumping || !this.onAir) return;
    this.pumping = true;
    try {
      this.schedule();
      const at = this.position();
      const ahead = this.airings.find(({ from }) => from > at && from - at < PRELOAD);
      if (ahead) void this.audioOf(ahead);
      const chunks = new Map<number, Promise<Buffer>>();
      for (const [listener, cursor] of [...this.cursors]) {
        if (listener.pending() > STUCK_BYTES) {
          this.leave(listener);
          listener.end();
          continue;
        }
        if (!chunks.has(cursor)) chunks.set(cursor, this.read(cursor, at));
        const chunk = await (chunks.get(cursor) as Promise<Buffer>);
        if (!this.cursors.has(listener)) continue;
        this.cursors.set(listener, at);
        if (chunk.length > 0) listener.write(chunk);
      }
    } finally {
      this.pumping = false;
    }
  }

  private position() {
    return Math.floor(((this.clock() - this.startedAt) / 1000) * BYTES_PER_SECOND);
  }

  /** Instante em que o ouvinte escuta essa posição. */
  private heardAt(position: number) {
    return this.startedAt + ((position + BEHIND) / BYTES_PER_SECOND) * 1000;
  }

  /** Completa a programação até depois do instante atual. */
  private schedule() {
    const horizon = this.position() + PRELOAD;
    while ((this.airings[this.airings.length - 1]?.to ?? 0) <= horizon) {
      const last = this.airings[this.airings.length - 1];
      const from = last?.to ?? 0;
      const talk = last && !last.talk && from >= this.talkAt ? this.announcer?.speak(this.heardAt(from)) : null;
      if (talk) {
        this.airings.push({ track: ANNOUNCER, from, to: from + talk.length, talk });
        this.talkAt = from + pause(TALK_EVERY);
      } else {
        if (this.queue.length === 0) this.queue = nextRound(this.tracks, [...this.airings].reverse().find((airing) => !airing.talk)?.track);
        const track = this.queue.shift() as RadioTrack;
        this.airings.push({ track, from, to: from + track.bytes });
      }
      if (this.airings.length > HISTORY) this.airings.shift();
    }
    const heard = this.position() - 2 * BEHIND;
    for (const airing of this.airings) if (airing.to < heard) airing.audio = undefined;
  }

  private audioOf(airing: Airing) {
    if (airing.talk) return Promise.resolve(airing.talk);
    airing.audio ??= this.load(airing.track.id).catch(() => {
      // Sem o arquivo, a música sai da programação e a próxima entra no lugar.
      this.tracks = this.tracks.filter(({ id }) => id !== airing.track.id);
      this.queue = [];
      airing.to = Math.max(airing.from, Math.min(airing.to, this.position()));
      this.airings = this.airings.filter(({ from }) => from <= airing.from);
      return Buffer.alloc(0);
    });
    return airing.audio;
  }

  private async read(from: number, to: number): Promise<Buffer> {
    const parts: Buffer[] = [];
    for (const airing of this.airings.filter((item) => item.from < to && item.to > from)) {
      const audio = await this.audioOf(airing);
      parts.push(audio.subarray(Math.max(0, from - airing.from), Math.min(to, airing.to) - airing.from));
    }
    return parts.length === 1 ? (parts[0] as Buffer) : Buffer.concat(parts);
  }

  private rest() {
    clearInterval(this.timer);
    this.timer = undefined;
  }
}
