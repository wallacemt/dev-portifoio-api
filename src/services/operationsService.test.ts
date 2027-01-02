import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import type { Prisma } from "@prisma/client";
import { env } from "../env";
import { prisma } from "../prisma/prismaClient";
import { readActiveAlerts } from "./alertmanagerClient";
import { checkHealth } from "./healthCheck";
import { getOperationsOverview } from "./operationsService";
import { readPortainer } from "./portainerClient";

const config = {
  CMS_API_URL: "http://portainer.internal",
  CMS_API_KEY: "token-de-teste",
  CMS_ENVIRONMENT_ID: "3",
  ALERTMANAGER_URL: "http://alertmanager.internal",
};
const original = { ...env };
const originalFindMany = prisma.project.findMany;
const ownerId = "685b41be6ba068f5fbe56d71";
const startsAt = "2026-12-01T12:00:00Z";
const SENSITIVE = /segredo|sensivel|rotulo|token-de-teste|\.internal|healthUrl/;
const projects = [
  {
    id: "p1",
    title: "API",
    stackName: "api",
    containerNames: ["web"],
    healthUrl: null,
  },
  {
    id: "p2",
    title: "Sem operação",
    stackName: null,
    containerNames: [],
    healthUrl: null,
  },
];
const stacks = [
  { Name: "api", EndpointId: 3 },
  { Name: "infra", EndpointId: 3 },
  { Name: "outro-ambiente", EndpointId: 4 },
];
const containers = [
  {
    Names: ["/web"],
    State: "running",
    Status: "Up 2 hours (healthy)",
    Labels: { "com.docker.compose.project": "api", secreto: "valor-do-rotulo" },
    Env: ["TOKEN=segredo"],
    Command: "comando-sensivel",
    Mounts: [{ Source: "/volume-sensivel" }],
  },
];
const alerts = [
  {
    labels: {
      stack: "api",
      alertname: "FilaAlta",
      severity: "warning",
      secreto: "valor-do-rotulo",
    },
    annotations: { description: "anotacao-sensivel" },
    generatorURL: "http://prometheus.internal",
    status: { state: "active" },
    startsAt,
  },
  {
    labels: { stack: "api", alertname: "Silenciado" },
    status: { state: "suppressed" },
    startsAt,
  },
];

beforeEach(() => {
  Object.assign(env, config);
});
afterEach(() => {
  Object.assign(env, original);
  prisma.project.findMany = originalFindMany;
});

function mockFetch(implementation: (...args: Parameters<typeof fetch>) => Promise<Response>) {
  return spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(implementation, {
      preconnect: globalThis.fetch.preconnect,
    })
  );
}

function mockRequests(portainerAvailable = true) {
  return mockFetch((input) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/v2/alerts") return Promise.resolve(Response.json(alerts));
    if (!portainerAvailable) return Promise.resolve(new Response("segredo", { status: 502 }));
    return Promise.resolve(Response.json(path === "/api/stacks" ? stacks : containers));
  });
}

function mockProjects() {
  const findMany = mock((input: Prisma.projectFindManyArgs) => Promise.resolve(input.where?.ignoreAttention ? [] : projects));
  Object.assign(prisma.project, { findMany });
  return findMany;
}

describe("panorama de operações", () => {
  it("agrupa projetos do dono e stacks avulsas e só retorna os campos permitidos", async () => {
    const request = mockRequests();
    const findProjects = mockProjects();
    try {
      const overview = await getOperationsOverview(ownerId, true);
      expect(findProjects.mock.calls[0]?.[0]?.where).toEqual({ ownerId });
      expect(request.mock.calls.map(([url]) => String(url))).toEqual([
        "http://portainer.internal/api/stacks",
        "http://portainer.internal/api/endpoints/3/docker/containers/json?all=1",
        "http://alertmanager.internal/api/v2/alerts?active=true",
      ]);
      for (const [, options] of request.mock.calls.slice(0, 2)) {
        expect(options).toMatchObject({
          method: "GET",
          headers: { "X-API-Key": config.CMS_API_KEY },
          redirect: "error",
        });
      }
      expect(request.mock.calls[2]?.[1]?.headers).toBeUndefined();
      expect(overview.integrations).toEqual({
        infrastructure: "available",
        alertmanager: "available",
      });
      expect(overview.projects[0]).toEqual({
        id: "p1",
        title: "API",
        stackName: "api",
        status: "degraded",
        health: "not_configured",
        missingContainers: [],
        containers: [{ names: ["web"], stackName: "api", state: "running" }],
        alerts: [{ name: "FilaAlta", severity: "warning", startsAt }],
        ignored: false,
      });
      expect(overview.projects[1]?.status).toBe("unknown");
      expect(overview.unassignedStacks.map(({ name }) => name)).toEqual(["infra"]);
      expect(JSON.stringify(overview)).not.toMatch(SENSITIVE);
      expect(Number.isNaN(Date.parse(overview.checkedAt))).toBe(false);
    } finally {
      request.mockRestore();
    }
  });

  it("mantém os alertas quando o inventário falha", async () => {
    const request = mockRequests(false);
    mockProjects();
    try {
      const overview = await getOperationsOverview(ownerId, true);
      expect(overview.integrations).toEqual({
        infrastructure: "unavailable",
        alertmanager: "available",
      });
      expect(overview.projects[0]).toMatchObject({
        status: "degraded",
        missingContainers: [],
        alerts: [{ name: "FilaAlta" }],
      });
    } finally {
      request.mockRestore();
    }
  });
});

describe("clientes de operações", () => {
  it("informa falta de configuração sem enviar requisições", async () => {
    env.CMS_API_KEY = undefined;
    env.ALERTMANAGER_URL = undefined;
    const request = mockRequests();
    try {
      await expect(readPortainer()).rejects.toMatchObject({ status: 503 });
      await expect(readActiveAlerts()).rejects.toMatchObject({ status: 503 });
      expect(request).not.toHaveBeenCalled();
    } finally {
      request.mockRestore();
    }
  });

  it("recusa respostas com formato inválido", async () => {
    const request = mockFetch(() => Promise.resolve(Response.json([{}])));
    try {
      await expect(readPortainer()).rejects.toMatchObject({ status: 502 });
      await expect(readActiveAlerts()).rejects.toMatchObject({ status: 502 });
    } finally {
      request.mockRestore();
    }
  });

  it("limita os dois clientes a cinco segundos e trata o cancelamento como indisponibilidade", async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const deadline = spyOn(AbortSignal, "timeout").mockImplementation(() => timeout(5));
    const request = mockFetch(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
        })
    );
    try {
      await expect(readPortainer()).rejects.toMatchObject({ status: 502 });
      await expect(readActiveAlerts()).rejects.toMatchObject({ status: 502 });
      expect(deadline.mock.calls).toEqual([[5000], [5000]]);
    } finally {
      request.mockRestore();
      deadline.mockRestore();
    }
  });
});

describe("URL de saúde", () => {
  it("recusa loopback, endereços internos e credenciais na URL", async () => {
    const urls = [
      "http://127.1",
      "http://[::ffff:10.0.0.1]",
      "http://169.254.169.254",
      "https://user:password@example.com",
    ];
    await Promise.all(
      urls.map(async (url) => {
        await expect(checkHealth(url)).resolves.toBe("failing");
      })
    );
    await expect(checkHealth(null)).resolves.toBe("not_configured");
  });
});
