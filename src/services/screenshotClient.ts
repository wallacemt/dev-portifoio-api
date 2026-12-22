import { env } from "../env";
import { devDebugger } from "../utils/devDebugger";
import { Exception } from "../utils/exception";

const NAVIGATION_TIMEOUT_MS = 25_000;
const REQUEST_TIMEOUT_MS = 40_000;
const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
} as const;
// Segunda camada contra SSRF: a página não busca subrecursos em rede interna.
const INTERNAL_REQUESTS = [
  "^(file|ftp|gopher|chrome):",
  "^https?://(localhost|127\\.|10\\.|192\\.168\\.|169\\.254\\.|172\\.(1[6-9]|2\\d|3[01])\\.|0\\.|\\[)",
];

export interface ScreenshotOptions {
  viewport: keyof typeof VIEWPORTS;
  fullPage: boolean;
}

export const isScreenshotConfigured = () => Boolean(env.SCREENSHOT_API_URL);

/** Browserless: https://docs.browserless.io/rest-apis/screenshot-api */
export async function takeScreenshot(url: string, { viewport, fullPage }: ScreenshotOptions): Promise<Buffer> {
  if (!env.SCREENSHOT_API_URL) throw new Exception("Captura de telas não configurada", 503);
  const endpoint = new URL("/screenshot", env.SCREENSHOT_API_URL);
  if (env.SCREENSHOT_API_TOKEN) endpoint.searchParams.set("token", env.SCREENSHOT_API_TOKEN);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "image/jpeg" },
      body: JSON.stringify({
        url,
        options: { type: "jpeg", quality: 82, fullPage },
        viewport: VIEWPORTS[viewport],
        gotoOptions: { waitUntil: "networkidle2", timeout: NAVIGATION_TIMEOUT_MS },
        // Site com conexão aberta (chat, analytics) nunca fica ocioso: captura o que houver.
        bestAttempt: true,
        waitForTimeout: 1000,
        rejectRequestPattern: INTERNAL_REQUESTS,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`browserless respondeu ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    // Nunca logar `endpoint`: a URL leva o token.
    devDebugger("Falha na captura de tela", error instanceof Error ? error.message : undefined, "warn");
    throw new Exception("Não foi possível capturar a página", 502);
  }
}
