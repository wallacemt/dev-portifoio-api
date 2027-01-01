import { describe, expect, it } from "bun:test";
import { operationStatus } from "./operationStatus";

describe("situação operacional", () => {
  const empty = {
    states: [],
    expectedContainerDown: false,
    health: "not_configured",
    activeAlert: false,
  } as const;
  const state = (input: Partial<Parameters<typeof operationStatus>[0]>) =>
    operationStatus({ ...empty, states: [], ...input });

  it("fica desconhecida sem evidência de funcionamento ou falha", () => {
    expect(state({})).toBe("unknown");
  });

  it("fica online com containers em execução ou uma URL saudável", () => {
    expect(state({ states: ["running"] })).toBe("online");
    expect(state({ health: "passing" })).toBe("online");
  });

  it("fica degradada com parte da stack parada, transição, alerta ou falha na URL", () => {
    expect(state({ states: ["running", "stopped"] })).toBe("degraded");
    expect(state({ states: ["restarting"] })).toBe("degraded");
    expect(state({ states: ["unhealthy"] })).toBe("degraded");
    expect(state({ states: ["starting"] })).toBe("degraded");
    expect(state({ activeAlert: true })).toBe("degraded");
    expect(state({ health: "failing" })).toBe("degraded");
  });

  it("fica offline com container esperado fora ou todos os containers parados", () => {
    expect(state({ expectedContainerDown: true, states: ["running"] })).toBe("offline");
    expect(state({ states: ["stopped"], health: "failing" })).toBe("offline");
  });
});
