import { devDebugger } from "./devDebugger";
import { Exception } from "./exception";
import { getRedisClient } from "./redisClient";

const HOUR = 3600;
const DAY = 86_400;
const MAX_MEMORY_ENTRIES = 10_000;

export const LEAD_LIMITS = {
  ip: [
    { max: 5, seconds: HOUR },
    { max: 20, seconds: DAY },
  ],
  email: [{ max: 3, seconds: DAY }],
  review: [
    { max: 3, seconds: HOUR },
    { max: 6, seconds: DAY },
  ],
  enrich: [{ max: 20, seconds: HOUR }],
} as const;

const memory = new Map<string, { count: number; expiresAt: number }>();

// ponytail: fallback por processo; com Redis fora e mais de uma réplica da
// API, cada réplica conta separado.
function hitMemory(key: string, seconds: number): { count: number; ttl: number } {
  const now = Date.now();
  if (memory.size > MAX_MEMORY_ENTRIES) memory.clear();
  const current = memory.get(key);
  const entry = current && current.expiresAt > now ? current : { count: 0, expiresAt: now + seconds * 1000 };
  entry.count++;
  memory.set(key, entry);
  return { count: entry.count, ttl: Math.ceil((entry.expiresAt - now) / 1000) };
}

async function hit(key: string, seconds: number): Promise<{ count: number; ttl: number }> {
  const redis = getRedisClient();
  if (!redis) return hitMemory(key, seconds);
  try {
    const count = await redis.incr(key);
    let ttl = await redis.ttl(key);
    if (ttl < 0) {
      await redis.expire(key, seconds);
      ttl = seconds;
    }
    return { count, ttl };
  } catch (error) {
    devDebugger("Rate limit de leads sem Redis", error, "warn");
    return hitMemory(key, seconds);
  }
}

/** `hash` já vem com HMAC: nenhum IP ou e-mail em claro chega ao Redis. */
export async function assertLeadRateLimit(scope: keyof typeof LEAD_LIMITS, hash: string): Promise<void> {
  for (const { max, seconds } of LEAD_LIMITS[scope]) {
    // biome-ignore lint/nursery/noAwaitInLoop: no máximo duas janelas, em ordem.
    const { count, ttl } = await hit(`lead-rl:${scope}:${seconds}:${hash}`, seconds);
    if (count > max) throw new Exception("rate_limited", 429, { retryAfter: ttl });
  }
}
