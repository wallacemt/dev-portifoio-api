import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpScope } from "../services/mcpTokenService";
import { MCP_COVERAGE } from "./coverage";
import { createMcpServer } from "./server";

const FORBIDDEN = /delete|remove|password|secret|token|email/i;
const LEAD = /lead/i;
const CONTROLLERS = join(__dirname, "../controllers");
const GUIDE = join(__dirname, "../../docs/mcp.md");

async function connect(scope: McpScope, leads = false) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1.0.0" });
  await createMcpServer({ ownerId: "685b41be6ba068f5fbe56d71", scope, leads }).connect(serverSide);
  await client.connect(clientSide);
  return client;
}

async function listTools(scope: McpScope, leads = false) {
  const client = await connect(scope, leads);
  const { tools } = await client.listTools();
  await client.close();
  return tools;
}

interface RouterLike {
  stack: { route?: { path: string; stack: { method?: string }[] } }[];
}

const methodsOf = (router: RouterLike | undefined) =>
  (router?.stack ?? []).flatMap(({ route }) => {
    const method = route?.stack[0]?.method;
    // `router.all` não tem método: é a resposta 405 do próprio MCP.
    return route && method ? [`${method.toUpperCase()} ${route.path}`] : [];
  });

/** Rotas privadas de todos os controllers, sem precisar registrar controller novo aqui. */
async function privateRoutes(): Promise<string[]> {
  const files = readdirSync(CONTROLLERS).filter((name) => name.endsWith("Controller.ts"));
  const modules = await Promise.all(files.map((file) => import(join(CONTROLLERS, file))));
  return modules
    .flatMap((module) => Object.entries(module as Record<string, new () => Record<string, RouterLike | undefined>>))
    .flatMap(([name, Controller]) => {
      const { router, routerPrivate } = new Controller();
      return [...methodsOf(router), ...methodsOf(routerPrivate)].map((route) => `${name.replace("Controller", "")} ${route}`);
    });
}

describe("MCP server tools (#40)", () => {
  it("hides every write tool from a read token", async () => {
    const tools = await listTools("read", true);
    expect(tools.length).toBeGreaterThan(0);
    expect(tools.every(({ annotations }) => annotations?.readOnlyHint)).toBe(true);
  });

  it("never exposes deletions or credentials, by name or by field", async () => {
    for (const { name, inputSchema } of await listTools("write", true)) {
      expect(name).not.toMatch(FORBIDDEN);
      for (const field of Object.keys(inputSchema.properties ?? {})) expect(field).not.toMatch(FORBIDDEN);
    }
  });

  it("shows leads only to a token with that permission", async () => {
    const names = async (leads: boolean) => (await listTools("write", leads)).map(({ name }) => name).filter((name) => LEAD.test(name));
    expect(await names(false)).toEqual([]);
    expect(await names(true)).toEqual(["get_lead_stats", "list_leads", "get_lead", "update_lead_status", "update_lead_status_batch"]);
  });

  it("offers the ready-made prompts", async () => {
    const client = await connect("write");
    const { messages } = await client.getPrompt({ name: "novo-projeto", arguments: { origem: "dono/app" } });
    expect(JSON.stringify(messages)).toContain("dono/app");
    expect(JSON.stringify((await client.getPrompt({ name: "resumo" })).messages)).not.toMatch(LEAD);
    await client.close();
  });
});

describe("MCP coverage", () => {
  it("has a tool or a written reason for every private route", async () => {
    expect((await privateRoutes()).sort()).toEqual(Object.keys(MCP_COVERAGE).sort());
  });

  it("maps only to tools that exist, and the guide lists them all", async () => {
    const names = (await listTools("write", true)).map(({ name }) => name);
    for (const entry of Object.values(MCP_COVERAGE)) if ("tool" in entry) expect(names).toContain(entry.tool);
    const guide = readFileSync(GUIDE, "utf8");
    expect(names.filter((name) => !guide.includes(`\`${name}\``))).toEqual([]);
  });
});
