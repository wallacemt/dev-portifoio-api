/**
 * Carga em lote da rádio: `bun src/services/importRadio.ts lista.json`, com `[{ "file", "title", "artist", "start"? }]`.
 * Pula as que já estão lá e não muda se a rádio está no ar. Rode com a API parada ou reabra a tela de músicas no fim.
 */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { songKey } from "../utils/songKey";
import { type RadioTrack, radioStore } from "./radioStore";
import { cutTrack } from "./trackCutter";

const PARALLEL = 4;

async function main() {
  const items = JSON.parse(await readFile(process.argv[2] ?? "", "utf8")) as { file: string; title: string; artist: string; start?: number }[];
  const catalog = await radioStore.readCatalog();
  const known = new Set(catalog.tracks.map(songKey));
  const pending = items.map((item, order) => ({ ...item, order })).filter(({ title, artist }) => !known.has(songKey({ title, artist })));
  const added: { order: number; track: RadioTrack }[] = [];
  const failed: string[] = [];
  const work = async () => {
    for (let item = pending.shift(); item; item = pending.shift()) {
      const { file, title, artist, order } = item;
      try {
        const { audio, start } = await cutTrack(file, item.start);
        const id = randomUUID();
        await radioStore.writeAudio(id, audio);
        added.push({ order, track: { id, title, artist, bytes: audio.length, start, addedAt: new Date().toISOString() } });
      } catch (error) {
        failed.push(`${title}: ${error instanceof Error ? error.message : error}`);
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, work));
  added.sort((a, b) => a.order - b.order);
  await radioStore.writeCatalog({ ...catalog, tracks: [...catalog.tracks, ...added.map(({ track }) => track)] });
  // biome-ignore lint/suspicious/noConsole: saída do script
  console.log(`${added.length} adicionadas, ${failed.length} com erro\n${failed.join("\n")}`);
}

void main();
