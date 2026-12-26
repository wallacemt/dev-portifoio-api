//biome-ignore-all lint/suspicious/noConsole: programa de linha de comando
/**
 * Agente da rádio: lê uma pasta de músicas e envia o que o dono liberou no admin. Nunca remove nada:
 * o que sumir da pasta aparece no admin para o dono decidir.
 * Uso: `bun run radio:agent "D:/Música" [--enviar]`. Sem `--enviar`, só mostra o que faria.
 * `--agendar` repete o envio de hora em hora (Windows); `--desagendar` desliga.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { cutTrack, readTags } from "../services/trackCutter";
import { creditFor, isAudio, LONG_SECONDS } from "./library";
import { schedule, unschedule } from "./schedule";

const CONFIG = join(homedir(), ".radio-agente.json");
const API = "https://api.wallacedev.com.br";
const PARALLEL = 4;
/** Arquivo mexido há menos que isto pode ainda estar sendo copiado. */
const SETTLE_MS = 60_000;
const MAX_FAILURES = 3;

interface Entry {
  size: number;
  mtime: number;
  file: string;
  title: string;
  artist: string;
  seconds: number;
}
interface Config {
  token?: string;
  api?: string;
  folder?: string;
  /** O que já foi lido, por caminho: não relê arquivo que não mudou. */
  seen?: Record<string, Entry>;
}

async function load(): Promise<Config> {
  try {
    return JSON.parse(await readFile(CONFIG, "utf8")) as Config;
  } catch {
    return {};
  }
}
const save = (config: Config) => writeFile(CONFIG, JSON.stringify(config), { mode: 0o600 });

function hashOf(path: string): Promise<string> {
  return new Promise((done, failed) => {
    const hash = createHash("sha1");
    createReadStream(path).on("data", (chunk) => hash.update(chunk)).on("end", () => done(hash.digest("hex"))).on("error", failed);
  });
}

async function scan(folder: string, config: Config) {
  const paths = (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((item) => item.isFile() && isAudio(item.name))
    .map((item) => join(item.parentPath, item.name));
  const songs: (Entry & { path: string })[] = [];
  const left: string[] = [];
  const seen: Record<string, Entry> = {};
  /** Tudo que continua na pasta, mesmo o que não dá para enviar agora. */
  const present = new Set<string>();
  // Outra pasta: o que foi lido da anterior não vale como presente.
  const known = config.folder === folder ? config.seen : undefined;
  let next = 0;
  const work = async () => {
    for (let path = paths[next++]; path; path = paths[next++]) {
      const before = known?.[path];
      // Em cópia ou com erro de leitura, o arquivo ainda está lá: não conta como sumido.
      if (before) present.add(before.file);
      try {
        const { size, mtimeMs: mtime } = await stat(path);
        if (Date.now() - mtime < SETTLE_MS) {
          left.push(`${path}: ainda sendo copiado`);
          continue;
        }
        let entry = config.seen?.[path];
        if (!entry || entry.size !== size || entry.mtime !== mtime) {
          const tags = await readTags(path);
          const credit = creditFor(path, tags);
          if (!credit) {
            left.push(`${path}: sem artista ou título`);
            continue;
          }
          entry = { size, mtime, file: await hashOf(path), seconds: tags.seconds, ...credit };
        }
        seen[path] = entry;
        present.add(entry.file);
        if (entry.seconds > LONG_SECONDS) left.push(`${path}: álbum ou obra longa`);
        else songs.push({ ...entry, path });
      } catch (error) {
        left.push(`${path}: ${error instanceof Error ? error.message : error}`);
      }
      if (next % 100 === 0) console.log(`  lidos ${next} de ${paths.length}…`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, work));
  await save({ ...config, folder, seen });
  return { songs, left, present: [...present] };
}

async function call<T>(config: Config, path: string, body: string | Buffer, type: string): Promise<T> {
  const response = await fetch(`${config.api ?? API}/radio/agent${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${config.token}`, "content-type": type },
    body,
    signal: AbortSignal.timeout(60_000),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (response.status === 401) {
    // Token trocado ou revogado: esquece o salvo para perguntar o novo na próxima vez.
    await save({ ...(await load()), token: undefined });
  }
  if (!response.ok) throw new Error(data.error ?? `a API respondeu ${response.status}`);
  return data;
}

async function main() {
  // O ffmpeg.exe pode estar ao lado do programa.
  process.env.PATH = `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}`;
  const args = process.argv.slice(2);
  if (args.includes("--desagendar")) return unschedule();
  const config = await load();
  config.api = process.env.RADIO_AGENT_API ?? config.api;
  // Perguntado, e não passado como argumento, para não ficar no histórico do terminal.
  config.token = process.env.RADIO_AGENT_TOKEN ?? config.token ?? prompt("Cole o token do agente (admin → Rádio → Pasta):")?.trim();
  const folder = args.find((arg) => !arg.startsWith("--")) ?? config.folder ?? prompt("Pasta das músicas:")?.trim();
  if (!(config.token && folder)) throw new Error("Preciso do token e da pasta.");

  console.log(`Lendo ${resolve(folder)}…`);
  const { songs, left, present } = await scan(resolve(folder), config);
  const plan = await call<{ send: string[]; skipped: Record<"repeated" | "pending" | "blocked" | "removed", number> }>(
    config,
    "/plan",
    JSON.stringify({ folder: basename(resolve(folder)), present, songs: songs.map(({ file, title, artist }) => ({ file, title, artist })) }),
    "application/json",
  );
  const { repeated, pending, blocked, removed = 0 } = plan.skipped;
  console.log(`\n${songs.length} músicas lidas: ${plan.send.length} para enviar, ${repeated} já na rádio ou repetidas, ${pending} de artista ainda sem escolha, ${blocked} bloqueadas, ${removed} removidas por você.`);
  if (left.length) console.log(`\nDe fora (${left.length}):\n  ${left.slice(0, 30).join("\n  ")}`);

  const byFile = new Map(songs.map((song) => [song.file, song]));
  const queue = plan.send.flatMap((file) => byFile.get(file) ?? []);
  if (args.includes("--agendar")) {
    // O token já foi aceito pela API: a tarefa roda sem perguntar nada.
    await save({ ...(await load()), token: config.token, api: config.api });
    return schedule(resolve(folder), __filename);
  }
  if (!args.includes("--enviar")) {
    if (queue.length) console.log(`\nSeriam enviadas:\n  ${queue.map(({ artist, title }) => `${artist}: ${title}`).join("\n  ")}`);
    console.log("\nSimulação: nada foi enviado. Para enviar, rode de novo com --enviar.");
    return;
  }
  let sent = 0;
  let failures = 0;
  for (const [index, { path, file, title, artist }] of queue.entries()) {
    try {
      const { audio, start } = await cutTrack(path);
      await call(config, `/tracks?${new URLSearchParams({ title, artist, file, start: String(start) })}`, audio, "audio/mpeg");
      sent++;
      failures = 0;
      console.log(`${index + 1}/${queue.length} ${artist}: ${title}`);
    } catch (error) {
      console.log(`${index + 1}/${queue.length} falhou, ${title}: ${error instanceof Error ? error.message : error}`);
      if (++failures === MAX_FAILURES) throw new Error("Três falhas seguidas: parei. Rodar de novo continua de onde ficou.");
    }
  }
  console.log(`\n${sent} enviadas. A rádio no ar não mudou de estado, e nada foi removido.`);
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
