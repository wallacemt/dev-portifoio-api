import { afterEach, beforeEach, expect, it, mock } from "bun:test";
import { fillServiceUsdPrices } from "./fillServiceUsdPrices";
import { prisma } from "./prismaClient";
import { SERVICE_USD_PRICES } from "./serviceUsdPrices";

const updatedAt = new Date("2025-01-01T00:00:00Z");
const originals = { findMany: prisma.service.findMany, update: prisma.service.update };
const update = mock();

beforeEach(() => {
  update.mockReset().mockResolvedValue({});
  Object.assign(prisma.service, {
    findMany: mock().mockResolvedValue([
      { id: "1", sId: "frontend-dev", updatedAt },
      { id: "2", sId: "backend-dev", updatedAt, ...SERVICE_USD_PRICES["backend-dev"] },
    ]),
    update,
  });
});

afterEach(() => {
  Object.assign(prisma.service, originals);
});

it("na simulação relata o que faria e não grava", async () => {
  const report = await fillServiceUsdPrices(false);
  expect(report).toContain("frontend-dev: USD 600 a 1750 (simulação)");
  expect(report).toContain("mobile-app: não encontrado");
  expect(report.join()).not.toContain("backend-dev");
  expect(update).not.toHaveBeenCalled();
});

it("ao aplicar grava só o que falta, sem mudar a data do serviço", async () => {
  await fillServiceUsdPrices(true);
  expect(update.mock.calls).toEqual([[{ where: { id: "1" }, data: { priceMinUsd: 600, priceMaxUsd: 1750, updatedAt } }]]);
});
