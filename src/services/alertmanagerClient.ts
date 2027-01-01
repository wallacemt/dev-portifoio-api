import { z } from "zod";
import { env } from "../env";
import { Exception } from "../utils/exception";

const alertSchema = z.array(
  z.object({
    labels: z.record(z.string()).and(z.object({ alertname: z.string().min(1) })),
    startsAt: z.string().datetime({ offset: true }),
    status: z.object({
      state: z.enum(["active", "suppressed", "unprocessed"]),
    }),
  })
);

export async function readActiveAlerts() {
  if (!env.ALERTMANAGER_URL) throw new Exception("Alertmanager não configurado", 503);
  try {
    const response = await fetch(new URL("/api/v2/alerts?active=true", env.ALERTMANAGER_URL), {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Falha na leitura de alertas");
    return alertSchema.parse(await response.json()).filter(({ status }) => status.state === "active");
  } catch {
    throw new Exception("Alertmanager indisponível", 502);
  }
}

export type ActiveAlert = Awaited<ReturnType<typeof readActiveAlerts>>[number];
