import { expect, it, mock, spyOn } from "bun:test";
import type { LookupAddress } from "node:dns";
import { EventEmitter } from "node:events";
// biome-ignore lint/performance/noNamespaceImport: o spy substitui a função no módulo nativo.
import * as dns from "node:dns/promises";
import type { ClientRequest, IncomingMessage } from "node:http";
// biome-ignore lint/performance/noNamespaceImport: o spy substitui a função no módulo nativo.
import * as https from "node:https";
import { checkHealth } from "./healthCheck";

it.each([
  [204, "passing"],
  [302, "passing"],
  [399, "passing"],
  [400, "failing"],
] as const)("classifica HTTP %i conectando só ao IP público validado", async (statusCode, expected) => {
  const resolver: {
    lookup(host: string, options: { all: true }): Promise<LookupAddress[]>;
  } = dns;
  const lookup = spyOn(resolver, "lookup").mockResolvedValue([{ address: "1.1.1.1", family: 4 }]);
  const request = spyOn(https, "request").mockImplementation((options, callback) => {
    expect(options).toMatchObject({
      hostname: "1.1.1.1",
      servername: "status.example.com",
      headers: { Host: "status.example.com" },
      path: "/check",
    });
    const response = {
      statusCode,
      headers: { location: "http://127.0.0.1" },
      destroy: mock(),
    };
    return Object.assign(new EventEmitter(), {
      end() {
        if (typeof callback === "function") callback(response as unknown as IncomingMessage);
      },
    }) as ClientRequest;
  });
  try {
    await expect(checkHealth("https://status.example.com/check")).resolves.toBe(expected);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    request.mockRestore();
    lookup.mockRestore();
  }
});
