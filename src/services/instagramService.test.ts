import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { env } from "../env";
import * as redisClient from "../utils/redisClient";
import { InstagramService, type InstagramPost, isInstagramImage, titleOf, toDrawings } from "./instagramService";

const cdn = "https://scontent-gru1-1.cdninstagram.com/v/a.jpg?oe=1";
const post = (id: string, day: number, extra: Partial<InstagramPost> = {}): InstagramPost => ({
  id,
  media_type: "IMAGE",
  media_url: cdn,
  permalink: `https://www.instagram.com/p/${id}/`,
  timestamp: `2025-08-${String(day).padStart(2, "0")}T12:00:00+0000`,
  ...extra,
});
const realFetch = globalThis.fetch;
const answer = (reply: (url: string, init?: RequestInit) => Response) => {
  globalThis.fetch = ((url: string, init?: RequestInit) => Promise.resolve(reply(String(url), init))) as unknown as typeof fetch;
};

beforeEach(() => {
  jest.spyOn(redisClient, "getRedisClient").mockReturnValue(null);
});
afterEach(() => {
  jest.restoreAllMocks();
  globalThis.fetch = realFetch;
  env.INSTAGRAM_ACCESS_TOKEN = undefined;
});

describe("título do desenho", () => {
  it("usa a primeira linha com texto, sem hashtags, menções e emojis", () => {
    expect(titleOf("🔥✨\nLuffy Gear 5 ✏️ #onepiece @amigo\nresto")).toBe("Luffy Gear 5");
    expect(titleOf("#anime #draw\n...")).toBeNull();
    expect(titleOf()).toBeNull();
  });
  it("corta legenda longa entre palavras", () => {
    const title = titleOf("palavra ".repeat(20)) ?? "";
    expect(title.endsWith("palavra…")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(61);
  });
});

describe("lista de desenhos", () => {
  it("ordena das mais recentes, com capa de vídeo e de álbum", () => {
    const posts = [
      post("a", 1), post("b", 9), post("c", 3), post("d", 4), post("e", 5),
      post("video", 8, { media_type: "VIDEO", media_url: undefined, thumbnail_url: "capa" }),
      post("album", 7, { media_type: "CAROUSEL_ALBUM", media_url: undefined, children: { data: [{ media_type: "IMAGE", media_url: "primeira" }] } }),
      post("vazio", 10, { media_url: undefined }),
    ];
    const drawings = toDrawings(posts);
    expect(drawings.map(({ id }) => id)).toEqual(["b", "video", "album", "e", "d", "c", "a"]);
    expect(drawings[1]?.source).toBe("capa");
    expect(drawings[2]?.source).toBe("primeira");
  });
  it("não expõe o endereço do Instagram nem o token", async () => {
    env.INSTAGRAM_ACCESS_TOKEN = "segredo";
    answer(() => Response.json({ data: [post("a", 1, { caption: "Jinbe" })] }));
    const list = await new InstagramService().list();
    expect(list).toEqual([{ id: "a", title: "Jinbe", permalink: "https://www.instagram.com/p/a/", postedAt: "2025-08-01T12:00:00.000Z", image: "/utilis/drawings/a/image" }]);
  });
  it("fica vazia sem token e com o Instagram fora do ar", async () => {
    expect(await new InstagramService().list()).toEqual([]);
    env.INSTAGRAM_ACCESS_TOKEN = "segredo";
    answer(() => new Response("", { status: 400 }));
    expect(await new InstagramService().list()).toEqual([]);
  });
});

describe("token", () => {
  it("vai no cabeçalho, nunca na URL, e lê a conta pelo id", async () => {
    env.INSTAGRAM_ACCESS_TOKEN = "segredo";
    const calls: { url: string; authorization: string | null }[] = [];
    answer((url, init) => {
      calls.push({ url, authorization: new Headers(init?.headers).get("authorization") });
      return Response.json({ data: [post("a", 1)] });
    });
    await new InstagramService().list();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toStartWith("https://graph.facebook.com/v27.0/17841450552571914/media?");
    expect(calls[0]?.url).not.toContain("segredo");
    expect(calls[0]?.authorization).toBe("Bearer segredo");
  });
});

describe("imagem do desenho", () => {
  it("só baixa da rede de imagens do Instagram", () => {
    expect(isInstagramImage(cdn)).toBe(true);
    for (const url of ["http://a.cdninstagram.com/x", "https://cdninstagram.com.evil.com/x", "https://127.0.0.1/x", "nada"]) expect(isInstagramImage(url)).toBe(false);
  });
  it("entrega a que está na lista e recusa as outras", async () => {
    env.INSTAGRAM_ACCESS_TOKEN = "segredo";
    answer((url) => (url === cdn ? new Response("img", { headers: { "content-type": "image/jpeg" } }) : Response.json({ data: [post("a", 1)] })));
    const service = new InstagramService();
    expect((await service.image("a")).type).toBe("image/jpeg");
    await expect(service.image("b")).rejects.toThrow("Desenho não encontrado");
  });
  it("mostra 5, mas ainda entrega a imagem de um desenho que saiu da lista", async () => {
    env.INSTAGRAM_ACCESS_TOKEN = "segredo";
    const posts = [1, 2, 3, 4, 5, 6].map((day) => post(`p${day}`, day));
    answer((url) => (url === cdn ? new Response("img", { headers: { "content-type": "image/jpeg" } }) : Response.json({ data: posts })));
    const service = new InstagramService();
    expect((await service.list()).map(({ id }) => id)).toEqual(["p6", "p5", "p4", "p3", "p2"]);
    expect((await service.image("p1")).type).toBe("image/jpeg");
  });
  it("responde 502 se a conexão cair no meio da imagem", async () => {
    env.INSTAGRAM_ACCESS_TOKEN = "segredo";
    const broken = () => new ReadableStream({ start: (controller) => controller.error(new Error("caiu")) });
    answer((url) => (url === cdn ? new Response(broken(), { headers: { "content-type": "image/jpeg" } }) : Response.json({ data: [post("a", 1)] })));
    await expect(new InstagramService().image("a")).rejects.toMatchObject({ status: 502 });
  });
  it("recusa resposta que não é imagem", async () => {
    env.INSTAGRAM_ACCESS_TOKEN = "segredo";
    answer((url) => (url === cdn ? new Response("<html>", { headers: { "content-type": "text/html" } }) : Response.json({ data: [post("a", 1)] })));
    await expect(new InstagramService().image("a")).rejects.toThrow("Não foi possível");
  });
});
