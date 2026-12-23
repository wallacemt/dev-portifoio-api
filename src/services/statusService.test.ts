import { expect, it } from "bun:test";
import { version } from "../../package.json";
import { serverStatus } from "./statusService";

it("GET /status informa a versão publicada da API", () => {
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(serverStatus().versao).toBe(version);
});
