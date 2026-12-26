import { env } from "../env";
import { cachedJson } from "../utils/cachedJson";
import { Exception } from "../utils/exception";
import { getRedisClient } from "../utils/redisClient";

const GRAPH = "https://graph.facebook.com/v27.0";
/** @wstm_arts. Vai pelo id: `me` é o usuário do sistema dono do token, e o nome da conta pode mudar. */
const ACCOUNT_ID = "17841450552571914";
const FIELDS = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{media_type,media_url,thumbnail_url}";
const SHOWN = 5;
/** Bem mais que os mostrados: o site pode servir uma página antiga, e as imagens dela precisam continuar abrindo. */
const FETCHED = 50;
const TIMEOUT_MS = 10_000;
const HOUR_S = 3600;
const DAY_S = 24 * HOUR_S;
const LAST_GOOD_TTL_S = 60 * DAY_S;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_TITLE = 60;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const LIST_KEY = "instagram:drawings:recent";
const LAST_GOOD_KEY = "instagram:drawings:last";

interface Media {
  media_type?: string;
  media_url?: string;
  thumbnail_url?: string;
}
export interface InstagramPost extends Media {
  id: string;
  caption?: string;
  permalink?: string;
  timestamp?: string;
  children?: { data?: Media[] };
}
interface StoredDrawing {
  id: string;
  /** Primeira linha da legenda, sem hashtags; null quando não sobra texto. */
  title: string | null;
  permalink: string;
  postedAt: string;
  /** Endereço temporário do Instagram: nunca sai da API. */
  source: string;
}
export type Drawing = Omit<StoredDrawing, "source"> & { image: string };

/** Vídeo entra pela capa; álbum, pela primeira imagem. */
const pictureOf = (media: Media): string | undefined => (media.media_type === "VIDEO" ? media.thumbnail_url : media.media_url);

export function titleOf(caption = ""): string | null {
  for (const line of caption.split("\n")) {
    const text = line
      .replace(/[#@][\p{L}\p{N}_.]+/gu, "")
      .replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, "")
      .replace(/\s+/g, " ")
      .replace(/^[\s\-–—|.,:;•]+|[\s\-–—|,:;•]+$/g, "");
    if (!/\p{L}/u.test(text)) continue;
    if (text.length <= MAX_TITLE) return text;
    return `${text.slice(0, MAX_TITLE).replace(/\s+\S*$/, "")}…`;
  }
  return null;
}

export function toDrawings(posts: InstagramPost[]): StoredDrawing[] {
  return posts
    .flatMap((post) => {
      const source = pictureOf(post) ?? post.children?.data?.map(pictureOf).find(Boolean);
      if (!(source && post.permalink && post.timestamp)) return [];
      return [{ id: post.id, title: titleOf(post.caption), permalink: post.permalink, postedAt: new Date(post.timestamp).toISOString(), source }];
    })
    .sort((a, b) => b.postedAt.localeCompare(a.postedAt));
}

/** O endereço vem da resposta do Instagram, mas a API só baixa da rede de imagens dele. */
export function isInstagramImage(source: string): boolean {
  if (!URL.canParse(source)) return false;
  const { protocol, hostname } = new URL(source);
  return protocol === "https:" && /\.(cdninstagram\.com|fbcdn\.net)$/.test(hostname);
}

async function graph<T>(path: string, token: string, params: Record<string, string>): Promise<T> {
  const response = await fetch(`${GRAPH}/${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Exception(`Instagram respondeu ${response.status}`, 502);
  return (await response.json()) as T;
}

async function load(token: string): Promise<StoredDrawing[]> {
  const { data = [] } = await graph<{ data?: InstagramPost[] }>(`${ACCOUNT_ID}/media`, token, { fields: FIELDS, limit: String(FETCHED) });
  const drawings = toDrawings(data);
  getRedisClient()?.set(LAST_GOOD_KEY, JSON.stringify(drawings), "EX", LAST_GOOD_TTL_S).catch(() => undefined);
  return drawings;
}

/** Os desenhos postados em @wstm_arts. Só leitura: a API nunca publica nem altera nada lá. */
export class InstagramService {
  /** Sem token ou com o Instagram fora do ar, a lista vem da última leitura boa ou vazia; nunca é erro. */
  async list(): Promise<Drawing[]> {
    return (await this.stored()).slice(0, SHOWN).map(({ source: _source, ...drawing }) => ({ ...drawing, image: `/utilis/drawings/${drawing.id}/image` }));
  }

  /** A imagem com endereço fixo: o do Instagram expira. Só entrega as das postagens recentes. */
  async image(id: string): Promise<{ type: string; body: Buffer }> {
    const drawing = (await this.stored()).find((item) => item.id === id);
    if (!(drawing && isInstagramImage(drawing.source))) throw new Exception("Desenho não encontrado", 404);
    const response = await fetch(drawing.source, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" }).catch(() => null);
    const type = response?.headers.get("content-type")?.split(";")[0] ?? "";
    const size = Number(response?.headers.get("content-length") ?? 0);
    if (!response?.ok || !IMAGE_TYPES.includes(type) || size > MAX_IMAGE_BYTES) throw new Exception("Não foi possível carregar o desenho", 502);
    const body = await response.arrayBuffer().catch(() => null);
    if (!body) throw new Exception("Não foi possível carregar o desenho", 502);
    return { type, body: Buffer.from(body) };
  }

  private async stored(): Promise<StoredDrawing[]> {
    const token = env.INSTAGRAM_ACCESS_TOKEN;
    if (!token) return [];
    try {
      return await cachedJson(LIST_KEY, HOUR_S, () => load(token));
    } catch (error) {
      // biome-ignore lint/suspicious/noConsole: também em produção; sem isto, um token revogado só apareceria como desenhos velhos ou sumidos.
      console.warn("[instagram] desenhos indisponíveis:", error instanceof Error ? error.message : "erro desconhecido");
      const last = await getRedisClient()?.get(LAST_GOOD_KEY).catch(() => null);
      return last ? (JSON.parse(last) as StoredDrawing[]) : [];
    }
  }
}
