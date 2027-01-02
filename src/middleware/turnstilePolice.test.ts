import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from "@jest/globals";
import express from "express";
import { AuthController } from "../controllers/authController";
import { OwnerController } from "../controllers/ownerController";
import { env } from "../env";
import { AuthService } from "../services/authService";
import { OwnerService } from "../services/ownerService";

const app = express()
  .use(express.json())
  .use("/auth", new AuthController().router)
  .use("/owner", new OwnerController().routerPublic);
const server = app.listen(0);
const realFetch = global.fetch;
const secretKey = env.TURNSTILE_SECRET_KEY;
let base = "";

beforeAll(() => {
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => {
  server.close();
});
afterEach(() => {
  env.TURNSTILE_SECRET_KEY = secretKey;
  jest.restoreAllMocks();
});

/** Simula só o siteverify; o pedido ao servidor do teste segue de verdade. */
function cloudflare(answer: object, status = 200) {
  const calls: string[] = [];
  jest.spyOn(global, "fetch").mockImplementation(((url: string, init?: RequestInit) => {
    if (!String(url).includes("siteverify")) return realFetch(url, init);
    calls.push(String(init?.body));
    return Promise.resolve({ status, json: () => Promise.resolve(answer) } as Response);
  }) as typeof fetch);
  return calls;
}

const post = (path: string, body?: object) =>
  fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });

const routes = [
  {
    path: "/auth/login",
    action: "owner-login",
    body: { email: "a@example.com", password: "x" },
    service: () => jest.spyOn(AuthService.prototype, "login").mockResolvedValue({ name: "Ana", token: "t" } as never),
  },
  {
    path: "/owner/685b41be6ba068f5fbe56d71/verify-secret-word",
    action: "owner-secret",
    body: { secretWord: "x" },
    service: () => jest.spyOn(OwnerService.prototype, "verifySecretWord").mockResolvedValue({ status: 200, isValid: true }),
  },
];

describe.each(routes)("Turnstile em $path", ({ path, action, body, service }) => {
  const passing = { success: true, action, hostname: "localhost" };
  const send = (turnstileToken: unknown = "token") => post(path, { ...body, turnstileToken });

  it("aceita a verificação feita com a própria ação", async () => {
    const called = service();
    const calls = cloudflare(passing);
    expect((await send()).status).toBe(200);
    expect(called).toHaveBeenCalledTimes(1);
    expect(calls[0]).toContain('"response":"token"');
  });

  it("recusa sem token, sem chegar ao service nem à Cloudflare", async () => {
    const called = service();
    const calls = cloudflare(passing);
    const responses = await Promise.all([null, "", 1, "a".repeat(2049)].map((token) => send(token)));
    expect(responses.map((response) => response.status)).toEqual([403, 403, 403, 403]);
    expect((await post(path)).status).toBe(403);
    expect(called).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it.each([
    { success: false, "error-codes": ["timeout-or-duplicate"] },
    { ...passing, action: "lead" },
    { ...passing, action: action === "owner-login" ? "owner-secret" : "owner-login" },
    { ...passing, hostname: "evil.com" },
  ])("recusa %o com a mesma resposta", async (answer) => {
    const called = service();
    cloudflare(answer);
    // O motivo da recusa sai no log; no teste ele só polui.
    jest.spyOn(console, "warn").mockReturnValue();
    const response = await send();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Verificação de segurança recusada. Tente de novo.", code: "captcha" });
    expect(called).not.toHaveBeenCalled();
  });

  it("segue se a Cloudflare não responder", async () => {
    const called = service();
    cloudflare({}, 500);
    expect((await send()).status).toBe(200);
    expect(called).toHaveBeenCalledTimes(1);
  });

  it("sem a chave, não exige token", async () => {
    env.TURNSTILE_SECRET_KEY = undefined;
    const called = service();
    const calls = cloudflare(passing);
    expect((await post(path, body)).status).toBe(200);
    expect(called).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
  });
});
