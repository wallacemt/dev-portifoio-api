import { env } from "../env";
import { Exception } from "../utils/exception";

/** A rádio é um app à parte: aqui só a rota de integração dela, usada pelo MCP. */
async function call(path: string, init: RequestInit = {}) {
  const token = env.RADIO_INTEGRATION_TOKEN;
  if (!token) throw new Exception("Rádio não configurada: falta RADIO_INTEGRATION_TOKEN", 503);
  const response = await fetch(`${env.RADIO_API_URL}/integration${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {
    throw new Exception("A rádio não respondeu", 503);
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Exception(String(body.error ?? "A rádio recusou o pedido"), response.status);
  return body;
}

export const radioClient = {
  list: () => call("/tracks"),
  update: (id: string, credit: { title: string; artist: string }) =>
    call(`/tracks/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(credit) }),
};
