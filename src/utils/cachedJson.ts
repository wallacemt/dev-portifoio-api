import { devDebugger } from "./devDebugger";
import { getRedisClient } from "./redisClient";

/** Lê do Redis ou carrega e grava. Redis fora do ar nunca derruba a leitura. */
export async function cachedJson<T>(key: string, ttlSeconds: number, load: () => Promise<T>, refresh = false): Promise<T> {
  const redis = getRedisClient();
  const hit = refresh ? null : await redis?.get(key).catch(() => null);
  if (hit) return JSON.parse(hit) as T;
  const value = await load();
  redis?.set(key, JSON.stringify(value), "EX", ttlSeconds).catch((error) => {
    devDebugger(`Erro ao gravar cache ${key}`, error, "warn");
  });
  return value;
}
