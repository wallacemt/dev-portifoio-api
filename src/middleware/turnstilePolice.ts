import type { NextFunction, Request, Response } from "express";
import { env } from "../env";
import { clientIp } from "../utils/clientIp";
import { type TurnstileAction, verifyTurnstile } from "../utils/turnstile";

const MAX_TOKEN = 2048;

/** Entrada do painel: com `TURNSTILE_SECRET_KEY`, exige a verificação feita com `action`. Sem a chave, não exige. */
export function turnstilePolice(action: TurnstileAction) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!env.TURNSTILE_SECRET_KEY) return next();
    const token: unknown = req.body?.turnstileToken;
    const valid =
      typeof token === "string" &&
      token.length > 0 &&
      token.length <= MAX_TOKEN &&
      (await verifyTurnstile(token, clientIp(req), action)) !== "invalid";
    // Mesma resposta para token ausente, vencido, repetido ou de outra ação.
    if (valid) return next();
    res.status(403).json({ error: "Verificação de segurança recusada. Tente de novo.", code: "captcha" });
  };
}
