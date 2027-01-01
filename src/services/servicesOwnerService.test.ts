import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { prisma } from "../prisma/prismaClient";
import { ServicesOwnerService } from "./servicesOwnerService";

const ownerId = "685b41be6ba068f5fbe56d71";
const base = { sId: "frontend-dev", category: "frontend", complexity: "basico", priceMin: 800, priceMax: 2500, currency: "R$" };
const rows = [
  { ...base, id: "a", priceMinUsd: 600, priceMaxUsd: 1750 },
  { ...base, id: "b", priceMinUsd: 600, priceMaxUsd: null },
  { ...base, id: "c", priceMaxUsd: 1750 },
  { ...base, id: "d" },
];
const reais = { min: 800, max: 2500, currency: "R$" };
const dolares = { min: 600, max: 1750, currency: "USD" };

const originals = {
  service: prisma.service.findMany,
  connection: prisma.connection.findMany,
  skill: prisma.skill.findMany,
  translation: prisma.translation.findMany,
};

beforeEach(() => {
  Object.assign(prisma.service, { findMany: mock().mockResolvedValue(rows) });
  for (const model of [prisma.connection, prisma.skill, prisma.translation]) {
    Object.assign(model, { findMany: mock().mockResolvedValue([]) });
  }
});

afterEach(() => {
  for (const model of Object.keys(originals) as (keyof typeof originals)[]) {
    Object.assign(prisma[model], { findMany: originals[model] });
  }
});

const list = async (language?: string) => (await new ServicesOwnerService().getServicesItems(ownerId, language)).services;

describe("preço dos serviços por idioma", () => {
  it.each(["pt", undefined])("em português ou sem idioma (%s) fica em reais", async (language) => {
    expect((await list(language)).map(({ price }) => price)).toEqual([reais, reais, reais, reais]);
  });

  it.each(["en", "ja"])("em %s usa o dólar e recua para reais se faltar algum valor", async (language) => {
    expect((await list(language)).map(({ price }) => price)).toEqual([dolares, reais, reais, reais]);
  });

  it("não expõe os campos em dólar soltos", async () => {
    for (const service of await list("en")) {
      expect(service).not.toHaveProperty("priceMinUsd");
      expect(service).not.toHaveProperty("priceMaxUsd");
    }
  });
});
