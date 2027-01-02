import { z } from "zod";

// O Portainer entrega variável sem valor como texto vazio.
const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  PORT: z.string().min(1),
  FRONTEND_URL: z
    .string({
      invalid_type_error: "Expected array, received string",
    })
    .transform((urlsString) => {
      const urls = JSON.parse(urlsString);
      //biome-ignore lint:regex is correct
      return urls.map((url: string) => url.replace(/\/$/, ""));
    }),
  JWT_SECRET: z.string().min(1),
  OPENROUTER_API_KEY: z.string(),
  CLOUDINARY_CLOUD_NAME: z.string(),
  CLOUDINARY_API_KEY: z.string(),
  CLOUDINARY_API_SECRET: z.string(),
  SELF_URL: z.string(),
  AI_MODEL: z.string().default("google/gemma-4-31b-it:free"),
  // Chat-completions endpoint the translation service calls. Defaults to
  // OpenRouter; point at a local Ollama instead (e.g.
  // http://ollama:11434/v1/chat/completions) to run bulk translation against
  // a local model without touching OPENROUTER_API_KEY/quota — Ollama ignores
  // the bearer token it's sent. Swap back to the OpenRouter default when done.
  AI_BASE_URL: z.string().url().default("https://openrouter.ai/api/v1/chat/completions"),
  REDIS_URL: z.string().optional(),
  UMAMI_API_URL: z.string().url().optional(),
  UMAMI_API_KEY: z.string().optional(),
  UMAMI_WEBSITE_ID: z.string().uuid().optional(),
  // Raises the GitHub REST rate limit from 60/hr (unauthenticated) to 5000/hr.
  // Optional: the owner-projects AI-suggestion feature still works without it,
  // just at the lower unauthenticated ceiling.
  GITHUB_TOKEN: z.string().optional(),
  // ponytail: single-tenant app, one owner's YouTube channel — hardcoded
  // default (resolved from https://www.youtube.com/@wallaceodev), override
  // via env if the channel ever changes.
  YOUTUBE_CHANNEL_ID: z.string().default("UCc5-Z-P3VOhC8_bR_F3TOkw"),
  YOUTUBE_UPLOADS_PLAYLIST_ID: z.string().default("UUc5-Z-P3VOhC8_bR_F3TOkw"),
  YOUTUBE_API_KEY: z.string().trim().min(1),
  /** Desenhos do Instagram (@wstm_arts), só leitura. Sem o token, a lista sai vazia. */
  INSTAGRAM_ACCESS_TOKEN: optionalText,
  /** URL pública do script.js; sem ela, deduzida de UMAMI_API_URL. */
  UMAMI_SCRIPT_URL: z.string().optional(),
  // Captura de telas (browserless). Sem a URL, a rota responde 503.
  SCREENSHOT_API_URL: z.string().optional(),
  SCREENSHOT_API_TOKEN: z.string().optional(),
  CMS_API_URL: optionalText,
  CMS_API_KEY: optionalText,
  CMS_ENVIRONMENT_ID: optionalText,
  ALERTMANAGER_URL: optionalText,
  // Rádio: armazém de objetos compatível com S3 (Garage). Sem as três primeiras,
  // a rádio fica fora do ar e a tela de músicas responde 503.
  /** A rádio é outro app: o MCP lê e corrige as músicas pela rota de integração dela. */
  RADIO_API_URL: z.string().default("http://rt-radio-api:8090/api"),
  RADIO_INTEGRATION_TOKEN: z.string().optional(),
  // Turnstile (a chave vale para os contatos e a entrada do painel). Sem ela, a entrada não exige verificação.
  // Leads (ADR-04/ADR-19). Sem as três chaves, /leads responde 503 e nada é
  // gravado em claro — o resto da API continua no ar.
  TURNSTILE_SECRET_KEY: z.string().optional(),
  TURNSTILE_ALLOWED_HOSTNAMES: z.string().default("wallacedev.com.br"),
  LEAD_ENCRYPTION_KEYS: z.string().optional(),
  LEAD_ENCRYPTION_KEY_ID: z.string().default("k1"),
  LEAD_HMAC_KEY: z.string().optional(),
  LEAD_RETENTION_DAYS: z.coerce.number().int().positive().default(365),
  // E-mails de contato (Resend). Sem a chave, os contatos ficam só no painel.
  RESEND_API_KEY: optionalText,
  MAIL_FROM_LEADS: optionalText.transform((value) => value ?? "Portfólio Wallace <leads@mail.wallacedev.com.br>"),
  MAIL_FROM_NOREPLY: optionalText.transform((value) => value ?? "Wallace Santana <no-reply@mail.wallacedev.com.br>"),
  /** Destino dos avisos e das respostas; sem elas, o e-mail da conta do dono. */
  LEAD_NOTIFY_TO: optionalText,
  LEAD_REPLY_TO: optionalText,
  /** Freio de emergência da resposta automática. */
  LEAD_CONFIRMATION_ENABLED: optionalText.transform((value) => value !== "false"),
  SITE_URL: optionalText.transform((value) => value ?? "https://wallacedev.com.br"),
  // OpenRouter's free-tier daily cap is per-account (depends on account credit —
  // ~50/day under $10, ~1000/day above it), so it must be changeable without a
  // redeploy (ADR-07).
  MAX_DAILY_REQUESTS: z.coerce.number().int().positive().default(45),
  // Worker's own sub-ceiling against the same shared counter (ADR-04), so the
  // on-demand/API path always keeps budget left over.
  WORKER_DAILY_BUDGET: z.coerce.number().int().positive().default(25),
  // Target languages for the translation worker/backfill (ADR-01/RF-03). `pt` is
  // the source language and is never a target.
  SUPPORTED_LANGUAGES: z.string().default("en,es,fr,ja,ko,zh,it"),
}).refine((data) => data.WORKER_DAILY_BUDGET < data.MAX_DAILY_REQUESTS, {
  message:
    "WORKER_DAILY_BUDGET must be lower than MAX_DAILY_REQUESTS — otherwise the worker's sub-ceiling never protects the on-demand path (ADR-04).",
  path: ["WORKER_DAILY_BUDGET"],
});

const parsedEnv = envSchema.parse(process.env);

export const env = {
  ...parsedEnv,
  SUPPORTED_LANGUAGES: parsedEnv.SUPPORTED_LANGUAGES.split(",")
    .map((lang) => lang.trim())
    .filter(Boolean),
};
