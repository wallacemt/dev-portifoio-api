import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { devDebugger } from "../utils/devDebugger";
import { Exception } from "../utils/exception";

const run = promisify(execFile);

/** Todos os trechos saem no mesmo formato: é o que permite emendar um no outro na transmissão. */
export const BYTES_PER_SECOND = 16_000; // MP3 de 128 kbps constantes
export const EXCERPT_SECONDS = 120;
const LOUDNESS = -18;
const MAX_BOOST_DB = 15;
const FADE = { in: 1.2, out: 3 };
/** O corte procura a respiração mais próxima, para não começar no meio de uma frase. */
const BREATH_SECONDS = 6;
const SCAN_RATE = 4000;
const MEASURED = /"input_i"\s*:\s*"(-?[\d.]+)"/;
// Só arquivos de áudio comuns: uma playlist faria o ffmpeg abrir outros endereços.
const INPUT = ["-hide_banner", "-nostdin", "-protocol_whitelist", "file,pipe", "-format_whitelist", "mp3,wav,flac,ogg,aac,mov,mp4,m4a"];

/** O formato da transmissão. */
const BROADCAST = ["-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "128k", "-reservoir", "0", "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3"];

async function ffmpeg(args: string[]): Promise<{ stdout: Buffer; stderr: Buffer }> {
  try {
    return await run("ffmpeg", args, { encoding: "buffer", maxBuffer: 256 * 1024 * 1024, timeout: 90_000 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Exception("ffmpeg não está instalado no servidor", 503);
    devDebugger("ffmpeg recusou o arquivo", error instanceof Error ? error.message : undefined, "warn");
    throw new Exception("Não foi possível ler esse áudio. Envie MP3, M4A, WAV, FLAC ou OGG.", 400);
  }
}

const DURATION = /Duration: (\d+):(\d+):([\d.]+)/;
const TAG = /^([a-z_]+)=(.*)$/i;

/** Tags e duração do arquivo, sem decodificar o áudio. */
export async function readTags(path: string): Promise<{ title?: string; artist?: string; seconds: number }> {
  const { stdout, stderr } = await ffmpeg([...INPUT.map((arg) => arg), "-i", path, "-map_metadata", "0:g", "-f", "ffmetadata", "-"]);
  const tags: Record<string, string> = {};
  for (const line of stdout.toString("utf8").split(/\r?\n/)) {
    const [, key, value] = TAG.exec(line) ?? [];
    if (key && value) tags[key.toLowerCase()] = value.replace(/\\(.)/g, "$1").trim();
  }
  const [, hours, minutes, seconds] = DURATION.exec(stderr.toString()) ?? [];
  return { title: tags.title, artist: tags.artist ?? tags.album_artist, seconds: Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds ?? 0) };
}

/** Energia de cada segundo da música. */
export function energyPerSecond(pcm: Buffer): number[] {
  const seconds = Math.floor(pcm.length / 2 / SCAN_RATE);
  return Array.from({ length: seconds }, (_, second) => {
    let sum = 0;
    for (let i = 0; i < SCAN_RATE; i++) sum += (pcm.readInt16LE((second * SCAN_RATE + i) * 2) / 32768) ** 2;
    return Math.sqrt(sum / SCAN_RATE);
  });
}

/** Começo do trecho mais intenso, recuado ou adiantado até o segundo mais calmo por perto. */
export function bestStart(energy: number[], length = EXCERPT_SECONDS): number {
  const last = energy.length - length;
  if (last <= 0) return 0;
  let sum = energy.slice(0, length).reduce((total, value) => total + value, 0);
  let best = { start: 0, sum };
  for (let start = 1; start <= last; start++) {
    sum += (energy[start + length - 1] ?? 0) - (energy[start - 1] ?? 0);
    if (sum > best.sum) best = { start, sum };
  }
  let quietest = best.start;
  for (let at = Math.max(0, best.start - BREATH_SECONDS); at <= Math.min(last, best.start + BREATH_SECONDS); at++) {
    if ((energy[at] ?? 1) < (energy[quietest] ?? 1)) quietest = at;
  }
  return quietest;
}

/** Corta, nivela o volume e converte. Sem `start`, escolhe sozinho a parte mais marcante. */
export async function cutTrack(path: string, start?: number): Promise<{ audio: Buffer; start: number }> {
  const scan = await ffmpeg([...INPUT, "-i", path, "-map", "0:a:0", "-ac", "1", "-ar", String(SCAN_RATE), "-f", "s16le", "-"]);
  const energy = energyPerSecond(scan.stdout);
  if (energy.length < 10) throw new Exception("A música precisa ter pelo menos 10 segundos", 400);
  if (start !== undefined && start > energy.length - 10) throw new Exception("O início escolhido passa do fim da música", 400);
  const from = start ?? bestStart(energy);
  const seconds = Math.min(EXCERPT_SECONDS, energy.length - from);
  const excerpt = ["-ss", String(from), "-t", String(seconds), "-i", path, "-map", "0:a:0"];

  const { stderr } = await ffmpeg([...INPUT, ...excerpt, "-af", "loudnorm=print_format=json", "-f", "null", "-"]);
  const measured = Number(MEASURED.exec(stderr.toString())?.[1]);
  if (!Number.isFinite(measured)) throw new Exception("Esse arquivo não tem som", 400);
  const gain = Math.min(MAX_BOOST_DB, LOUDNESS - measured);
  const filters = `volume=${gain.toFixed(2)}dB,alimiter=limit=0.84:level=false,afade=t=in:d=${FADE.in},afade=t=out:st=${seconds - FADE.out}:d=${FADE.out}`;
  const { stdout } = await ffmpeg([
    ...INPUT, ...excerpt, "-map_metadata", "-1", "-af", filters, ...BROADCAST, "-",
  ]);
  return { audio: stdout, start: from };
}

/** Uma fala é curta: mais que isto costuma ser arquivo errado. */
export const VOICE_SECONDS = 30;
/** A voz fica um pouco acima da música. */
const VOICE_LOUDNESS = -17;
const VOICE_CHAIN = "highpass=f=80,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=140";

/** Fala enviada pelo painel: limpa, nivela o volume, deixa um respiro antes e depois e converte. */
export async function cutVoice(path: string): Promise<Buffer> {
  const { stderr: probe } = await ffmpeg([...INPUT, "-i", path, "-map", "0:a:0", "-af", `${VOICE_CHAIN},loudnorm=print_format=json`, "-f", "null", "-"]);
  const [, hours, minutes, seconds] = DURATION.exec(probe.toString()) ?? [];
  if (Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds ?? 0) > VOICE_SECONDS) throw new Exception(`A fala pode ter até ${VOICE_SECONDS} segundos`, 400);
  const measured = Number(MEASURED.exec(probe.toString())?.[1]);
  if (!Number.isFinite(measured)) throw new Exception("Esse arquivo não tem som", 400);
  const gain = Math.min(MAX_BOOST_DB, VOICE_LOUDNESS - measured);
  const filters = `${VOICE_CHAIN},volume=${gain.toFixed(2)}dB,alimiter=limit=0.84:level=false,adelay=350:all=1,apad=pad_dur=0.6`;
  const { stdout } = await ffmpeg([...INPUT, "-i", path, "-map", "0:a:0", "-map_metadata", "-1", "-af", filters, ...BROADCAST, "-"]);
  return stdout;
}
