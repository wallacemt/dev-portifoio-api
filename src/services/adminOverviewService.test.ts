import { afterEach, beforeEach, expect, it, mock } from "bun:test";
import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma/prismaClient";
import { AdminOverviewService } from "./adminOverviewService";
import { BASELINE_PRICING } from "./pricingService";

const ownerId = "685b41be6ba068f5fbe56d71";
const earlier = new Date("2025-01-01T00:00:00Z");
const recent = new Date("2025-02-01T00:00:00Z");
const future = new Date("2099-01-01T00:00:00Z");
const service = new AdminOverviewService();

const dated = (createdAt: Date | null, count = 1) => ({ _count: count, _max: { createdAt } });
const updated = (updatedAt: Date | null, count = 1) => ({ _count: count, _max: { updatedAt } });

const originals = {
  owner: { findUnique: prisma.owner.findUnique },
  certification: { findMany: prisma.certification.findMany },
  lead: { aggregate: prisma.lead.aggregate },
  review: { aggregate: prisma.review.aggregate },
  project: { findMany: prisma.project.findMany },
  translation: { aggregate: prisma.translation.aggregate, count: prisma.translation.count },
};

const findOwner = mock();
const findCertifications = mock();
const aggregateLeads = mock<(query: Prisma.LeadAggregateArgs) => Promise<ReturnType<typeof dated>>>();
const aggregateReviews = mock();
const aggregateTranslations = mock();

beforeEach(() => {
  findOwner.mockReset().mockResolvedValue({
    tagline: "Texto",
    manifesto: "Manifesto",
    availability: { status: "available", openTo: [], availableFrom: null },
    pricing: { ...BASELINE_PRICING, lastMarketReview: future },
  });
  findCertifications.mockReset().mockResolvedValue([]);
  aggregateLeads.mockReset().mockResolvedValue(dated(null, 0));
  aggregateReviews.mockReset().mockResolvedValue(dated(null, 0));
  aggregateTranslations.mockReset().mockResolvedValue(updated(null, 0));
  Object.assign(prisma.owner, { findUnique: findOwner });
  Object.assign(prisma.certification, { findMany: findCertifications });
  Object.assign(prisma.lead, { aggregate: aggregateLeads });
  Object.assign(prisma.review, { aggregate: aggregateReviews });
  Object.assign(prisma.translation, { aggregate: aggregateTranslations, count: mock().mockResolvedValue(0) });
  Object.assign(prisma.project, { findMany: mock().mockResolvedValue([]) });
});

afterEach(() => {
  for (const model of Object.keys(originals) as (keyof typeof originals)[]) {
    Object.assign(prisma[model], originals[model]);
  }
});

it("retorna uma lista vazia sem pendências", async () => {
  expect(await service.getNotifications(ownerId)).toEqual([]);
});

it("agrupa contatos novos e muda o ID quando chega outro contato, mesmo com o mesmo total", async () => {
  aggregateLeads.mockResolvedValueOnce(dated(earlier));
  const first = await service.getNotifications(ownerId);
  expect(first).toEqual([
    {
      id: "new_leads:2025-01-01T00:00:00.000Z:1",
      type: "new_leads",
      severity: "info",
      title: "Contatos novos",
      count: 1,
      date: earlier.toISOString(),
      href: "/owner/leads",
    },
  ]);
  aggregateLeads.mockResolvedValueOnce(dated(earlier));
  expect(await service.getNotifications(ownerId)).toEqual(first);
  aggregateLeads.mockResolvedValueOnce(dated(recent));
  const [next] = await service.getNotifications(ownerId);
  expect(next?.id).not.toBe(first[0]?.id);
  expect(aggregateLeads).toHaveBeenCalledWith({ where: { ownerId, status: "new" }, _count: true, _max: { createdAt: true } });
});

it("agrupa avaliações pendentes do dono", async () => {
  aggregateReviews.mockResolvedValue(dated(recent, 2));
  const notifications = await service.getNotifications(ownerId);
  expect(notifications).toMatchObject([{ type: "pending_reviews", count: 2, date: recent.toISOString(), href: "/owner/reviews" }]);
  expect(aggregateReviews).toHaveBeenCalledWith({ where: { ownerId, status: "pending" }, _count: true, _max: { createdAt: true } });
});

it("agrupa traduções com falha pela atualização mais recente", async () => {
  aggregateTranslations.mockResolvedValue(updated(recent, 3));
  expect(await service.getNotifications(ownerId)).toMatchObject([
    { type: "failed_translations", severity: "error", count: 3, date: recent.toISOString(), href: "/owner/integrations" },
  ]);
  expect(aggregateTranslations).toHaveBeenCalledWith({ where: { status: "failed" }, _count: true, _max: { updatedAt: true } });
});

it("agrupa avisos de contato com falha, inclusive de contatos já lidos", async () => {
  aggregateLeads.mockImplementation((args) => Promise.resolve(args.where?.notifyStatus === "failed" ? dated(recent, 2) : dated(null, 0)));
  expect(await service.getNotifications(ownerId)).toMatchObject([
    { type: "failed_lead_notifications", severity: "error", count: 2, date: recent.toISOString(), href: "/owner/leads" },
  ]);
  expect(aggregateLeads).toHaveBeenCalledWith({ where: { ownerId, notifyStatus: "failed" }, _count: true, _max: { createdAt: true } });
});

it("não renova o aviso de falha quando o contato é editado", async () => {
  let editedAt = recent;
  // Responde só os campos pedidos, como o Prisma faz.
  aggregateLeads.mockImplementation((args) => {
    if (args.where?.notifyStatus !== "failed") return Promise.resolve(dated(null, 0));
    const row = { createdAt: earlier, updatedAt: editedAt };
    const _max = Object.fromEntries(Object.keys(args._max ?? {}).map((field) => [field, row[field as keyof typeof row]]));
    return Promise.resolve({ _count: 1, _max } as ReturnType<typeof dated>);
  });
  const first = await service.getNotifications(ownerId);
  editedAt = future;
  expect(await service.getNotifications(ownerId)).toEqual(first);
  expect(first).toMatchObject([{ date: earlier.toISOString() }]);
});

it("agrupa certificações com validade expirada ou previsão atrasada", async () => {
  findCertifications.mockResolvedValue([
    { status: "planned", targetDate: earlier, expirationDate: null },
    { status: "obtained", targetDate: null, expirationDate: recent },
    { status: null, targetDate: null, expirationDate: earlier },
    { status: "obtained", targetDate: earlier, expirationDate: future },
    { status: "in_progress", targetDate: future, expirationDate: null },
  ]);
  expect(await service.getNotifications(ownerId)).toMatchObject([
    { type: "overdue_certifications", count: 3, date: recent.toISOString(), href: "/owner/education" },
  ]);
});

it("usa o prazo da revisão de preços e ordena a lista da data mais recente para a mais antiga", async () => {
  findOwner.mockResolvedValue({ pricing: { ...BASELINE_PRICING, lastMarketReview: earlier, reviewIntervalDays: 1 } });
  aggregateReviews.mockResolvedValue(dated(recent));
  expect(await service.getNotifications(ownerId)).toMatchObject([
    { type: "pending_reviews" },
    { type: "pricing_review_due", count: 1, date: "2025-01-02T00:00:00.000Z", href: "/owner/account" },
  ]);
});

it("considera o hero completo sem destaque e sem data de disponibilidade", async () => {
  expect(await service.getOverview(ownerId)).toMatchObject({ heroMissing: [], pricingReviewDue: false });
});
