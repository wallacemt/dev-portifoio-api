import { randomUUID } from "node:crypto";
import { env } from "../env";
import { devDebugger } from "./devDebugger";
import { Exception } from "./exception";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 3000;
/** O site precisa enviar as mesmas ações (`portifolio-ws`, `hooks/use-turnstile.ts`). */
export const TURNSTILE_ACTIONS = { lead: "lead", ownerSecret: "owner-secret", ownerLogin: "owner-login" } as const;
export type TurnstileAction = (typeof TURNSTILE_ACTIONS)[keyof typeof TURNSTILE_ACTIONS];

/**
 * `unavailable` = o Cloudflare não respondeu: o pedido segue (fail-open controlado, ADR-04);
 * o lead fica "unverified" e a entrada do painel continua protegida pela senha.
 */
export async function verifyTurnstile(
  token: string,
  ip: string,
  action: TurnstileAction
): Promise<"ok" | "invalid" | "unavailable"> {
  if (!env.TURNSTILE_SECRET_KEY) throw new Exception("unavailable", 503);
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: env.TURNSTILE_SECRET_KEY,
        response: token,
        remoteip: ip,
        idempotency_key: randomUUID(),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status >= 500) return "unavailable";
    const result = (await response.json()) as {
      success?: boolean;
      "error-codes"?: string[];
      hostname?: string;
      action?: string;
      metadata?: { result_with_testing_key?: boolean };
    };
    // As chaves de teste do Cloudflare não devolvem action nem o hostname real.
    if (env.NODE_ENV !== "production" && result.metadata?.result_with_testing_key) {
      return result.success ? "ok" : "invalid";
    }
    const allowed = env.TURNSTILE_ALLOWED_HOSTNAMES.split(",").map((host) => host.trim());
    if (result.success === true && result.action === action && allowed.includes(result.hostname ?? "")) return "ok";
    // Também em produção: sem o motivo, uma configuração errada parece robô. Nada aqui identifica a pessoa.
    // biome-ignore lint: o motivo da recusa precisa aparecer no log
    console.warn(
      `Turnstile recusou: ${JSON.stringify({ errors: result["error-codes"], action: result.action, hostname: result.hostname })}`
    );
    return "invalid";
  } catch (error) {
    devDebugger("Turnstile indisponível", error, "warn");
    return "unavailable";
  }
}
