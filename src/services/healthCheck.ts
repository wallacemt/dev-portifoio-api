import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { isPublicAddress } from "../utils/publicUrl";

export type HealthCheck = "passing" | "failing" | "not_configured";

async function probe(value: string, signal: AbortSignal): Promise<boolean> {
  const url = new URL(value);
  const secure = url.protocol === "https:";
  if ((!secure && url.protocol !== "http:") || url.username || url.password) return false;

  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const literal = isIP(hostname);
  const addresses = literal ? [{ address: hostname }] : await lookup(hostname, { all: true });
  const [target] = addresses;
  if (!(target && addresses.every(({ address }) => isPublicAddress(address)))) return false;
  signal.throwIfAborted();

  // Conecta ao IP validado, mantendo o Host e o nome usado no certificado TLS.
  const request = secure ? httpsRequest : httpRequest;
  return await new Promise<boolean>((resolve, reject) => {
    const req = request(
      {
        hostname: target.address,
        port: url.port || undefined,
        path: url.pathname + url.search,
        method: "GET",
        headers: { Host: url.host },
        ...(secure && !literal && { servername: hostname }),
        agent: false,
        signal,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        resolve(status >= 200 && status < 400);
        res.destroy();
      }
    );
    req.on("error", reject);
    req.end();
  });
}

export async function checkHealth(value: string | null): Promise<HealthCheck> {
  if (!value) return "not_configured";
  const signal = AbortSignal.timeout(5000);
  const passed = await new Promise<boolean>((resolve) => {
    signal.addEventListener("abort", () => resolve(false), { once: true });
    probe(value, signal).then(resolve, () => resolve(false));
  });
  return passed ? "passing" : "failing";
}
