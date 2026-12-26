import { describe, expect, it } from "bun:test";
import { scriptFor } from "./schedule";

describe("sincronização automática", () => {
  it("protege caminhos com espaço e %", () => {
    expect(scriptFor(["C:\\bun.exe", "a.ts"], "D:\\100% Música", "x.log")).toContain('"C:\\bun.exe" "a.ts" "D:\\100%% Música" --enviar > "x.log" 2>&1');
  });
});
