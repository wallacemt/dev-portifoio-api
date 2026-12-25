import { createHash } from "node:crypto";
import { env } from "../env";
import { cachedJson } from "../utils/cachedJson";
import { devDebugger } from "../utils/devDebugger";
import { Exception } from "../utils/exception";
import { getRedisClient } from "../utils/redisClient";

const GRAPH = "https://graph.instagram.com";
const ACCOUNT = "w_stm_arts";
const FIELDS = "id,username,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{media_type,media_url,thumbnail_url}";
const SHOWN = 5;
/** Mais que os mostrados: uma postagem sem imagem não deixa buraco. */
const FETCHED = 10;
const TIMEOUT_MS = 10_000;
const HOUR_S = 3600;
const DAY_S = 24 * HOUR_S;
/** O token vale 60 dias a partir da última renovação. */
const TOKEN_TTL_S = 60 * DAY_S;
const RENEW_AFTER_MS = 7 * DAY_S * 1000;
const RENEW_RETRY_S = DAY_S;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_TITLE = 60;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const LIST_KEY = "instagram:drawings";
const LAST_GOOD_KEY = "instagram:drawings:last";

interface Media {
  media_type?: string;
  media_url?: string;
  thumbnail_url?: string;
}
export interface InstagramPost extends Media {
  id: string;
  username?: string;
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

/** Só a conta dos desenhos: um token gerado para outra conta não publica nada aqui. */
export function toDrawings(posts: InstagramPost[]): StoredDrawing[] {
  return posts
    .flatMap((post) => {
      const source = pictureOf(post) ?? post.children?.data?.map(pictureOf).find(Boolean);
      if (post.username !== ACCOUNT || !source || !post.permalink || !post.timestamp) return [];
      return [{ id: post.id, title: titleOf(post.caption), permalink: post.permalink, postedAt: new Date(post.timestamp).toISOString(), source }];
    })
    .sort((a, b) => b.postedAt.localeCompare(a.postedAt))
    .slice(0, SHOWN);
}

/** O endereço vem da resposta do Instagram, mas a API só baixa da rede de imagens dele. */
export function isInstagramImage(source: string): boolean {
  if (!URL.canParse(source)) return false;
  const { protocol, hostname } = new URL(source);
  return protocol === "https:" && /\.(cdninstagram\.com|fbcdn\.net)$/.test(hostname);
}

/** Nunca incluir a URL em erro ou log: ela leva o token. */
async function graph<T>(path: string, params: Record<string, string>): Promise<T> {
  const response = await fetch(`${GRAPH}/${path}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Exception(`Instagram respondeu ${response.status}`, 502);
  return (await response.json()) as T;
}

/**
 * O token do Portainer é só o primeiro: a cada semana a API pede a renovação e
 * guarda o novo no Redis, em uma chave ligada ao original. Trocar o token no
 * Portainer começa uma chave nova.
 */
async function currentToken(original: string): Promise<string> {
  const redis = getRedisClient();
  if (!redis) return original;
  const key = `instagram:token:${createHash("sha256").update(original).digest("hex").slice(0, 16)}`;
  const saved = await redis.get(key).catch(() => null);
  const { token, renewedAt } = saved ? (JSON.parse(saved) as { token: string; renewedAt: number }) : { token: original, renewedAt: 0 };
  if (Date.now() - renewedAt < RENEW_AFTER_MS) return token;
  // Token com menos de 24 h ainda não renova: uma tentativa por dia basta.
  const free = await redis.set(`${key}:retry`, "1", "EX", RENEW_RETRY_S, "NX").catch(() => null);
  if (!free) return token;
  try {
    const renewed = await graph<{ access_token: string }>("refresh_access_token", { grant_type: "ig_refresh_token", access_token: token });
    await redis.set(key, JSON.stringify({ token: renewed.access_token, renewedAt: Date.now() }), "EX", TOKEN_TTL_S);
    return renewed.access_token;
  } catch (error) {
    devDebugger("Token do Instagram não renovado", error instanceof Error ? error.message : undefined, "warn");
    return token;
  }
}

async function load(original: string): Promise<StoredDrawing[]> {
  const { data = [] } = await graph<{ data?: InstagramPost[] }>("me/media", {
    fields: FIELDS,
    limit: String(FETCHED),
    access_token: await currentToken(original),
  });
  const drawings = toDrawings(data);
  if (data.length && !drawings.length) devDebugger(`Nenhuma postagem de @${ACCOUNT}: o token é de outra conta?`, undefined, "warn");
  getRedisClient()?.set(LAST_GOOD_KEY, JSON.stringify(drawings), "EX", TOKEN_TTL_S).catch(() => undefined);
  return drawings;
}

/** Os desenhos postados em @w_stm_arts. Só leitura: a API nunca publica nem altera nada lá. */
export class InstagramService {
  /** Sem token ou com o Instagram fora do ar, a lista vem da última leitura boa ou vazia; nunca é erro. */
  async list(): Promise<Drawing[]> {
    return (await this.stored()).map(({ source: _source, ...drawing }) => ({ ...drawing, image: `/utilis/drawings/${drawing.id}/image` }));
  }

  /** A imagem com endereço fixo: o do Instagram expira. Só entrega as que estão na lista. */
  async image(id: string): Promise<{ type: string; body: Buffer }> {
    const drawing = (await this.stored()).find((item) => item.id === id);
    if (!(drawing && isInstagramImage(drawing.source))) throw new Exception("Desenho não encontrado", 404);
    const response = await fetch(drawing.source, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" }).catch(() => null);
    const type = response?.headers.get("content-type")?.split(";")[0] ?? "";
    const size = Number(response?.headers.get("content-length") ?? 0);
    if (!response?.ok || !IMAGE_TYPES.includes(type) || size > MAX_IMAGE_BYTES) throw new Exception("Não foi possível carregar o desenho", 502);
    return { type, body: Buffer.from(await response.arrayBuffer()) };
  }

  private async stored(): Promise<StoredDrawing[]> {
    const token = env.INSTAGRAM_ACCESS_TOKEN;
    if (!token) return [];
    try {
      return await cachedJson(LIST_KEY, HOUR_S, () => load(token));
    } catch (error) {
      devDebugger("Desenhos do Instagram indisponíveis", error instanceof Error ? error.message : undefined, "warn");
      const last = await getRedisClient()?.get(LAST_GOOD_KEY).catch(() => null);
      return last ? (JSON.parse(last) as StoredDrawing[]) : [];
    }
  }
}
