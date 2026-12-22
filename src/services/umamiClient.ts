import { env } from '../env';
import { Exception } from '../utils/exception';

type Query = Record<string, string | number>;

export const isUmamiConfigured = () =>
  Boolean(env.UMAMI_API_URL && env.UMAMI_API_KEY);

async function umamiRequest<T>(
  path: string,
  { query, body }: { query?: Query; body?: object }
): Promise<T> {
  if (!isUmamiConfigured()) {
    throw new Exception('Analytics não configurado', 503);
  }
  try {
    const url = new URL(`/api${path}`, env.UMAMI_API_URL);
    for (const [key, value] of Object.entries(query ?? {}))
      url.searchParams.set(key, String(value));
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${env.UMAMI_API_KEY}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`Umami respondeu ${response.status}`);
    return (await response.json()) as T;
  } catch {
    throw new Exception('Analytics indisponível', 502);
  }
}

export const umamiGet = <T>(path: string, query?: Query): Promise<T> =>
  umamiRequest<T>(path, { query });

export const umamiPost = <T>(path: string, body: object): Promise<T> =>
  umamiRequest<T>(path, { body });
