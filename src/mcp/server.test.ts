import { describe, expect, it } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpScope } from "../services/mcpTokenService";
import { createMcpServer } from "./server";

const FORBIDDEN = /lead|delete|remove|password|secret|token|email/i;

async function listTools(scope: McpScope) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1.0.0" });
  await createMcpServer({ ownerId: "685b41be6ba068f5fbe56d71", scope }).connect(serverSide);
  await client.connect(clientSide);
  const { tools } = await client.listTools();
  await client.close();
  return tools;
}

describe("MCP server tools (#40)", () => {
  it("hides every write tool from a read token", async () => {
    const tools = await listTools("read");
    expect(tools.length).toBeGreaterThan(0);
    expect(tools.every(({ annotations }) => annotations?.readOnlyHint)).toBe(true);
  });

  it("never exposes leads, deletions or credentials, by name or by field", async () => {
    for (const { name, inputSchema } of await listTools("write")) {
      expect(name).not.toMatch(FORBIDDEN);
      for (const field of Object.keys(inputSchema.properties ?? {})) expect(field).not.toMatch(FORBIDDEN);
    }
  });
});
