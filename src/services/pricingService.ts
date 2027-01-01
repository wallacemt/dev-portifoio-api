import type { OwnerPricing } from "@prisma/client";
import { prisma } from "../prisma/prismaClient";
import { Exception } from "../utils/exception";
import { type PricingInput, pricingSchema } from "../validations/pricingValidation";

const DAY_MS = 86_400_000;

/** Baseline da pesquisa de 2026-11-18 (ADR-20), usado até o dono salvar as próprias faixas. */
export const BASELINE_PRICING: OwnerPricing = {
  budgetRanges: {
    BRL: [
      { key: "r1", min: null, max: 2000 },
      { key: "r2", min: 2000, max: 6000 },
      { key: "r3", min: 6000, max: 15_000 },
      { key: "r4", min: 15_000, max: null },
    ],
    USD: [
      { key: "r1", min: null, max: 1500 },
      { key: "r2", min: 1500, max: 3500 },
      { key: "r3", min: 3500, max: 7500 },
      { key: "r4", min: 7500, max: null },
    ],
  },
  lastMarketReview: new Date("2026-11-18T00:00:00.000Z"),
  reviewIntervalDays: 182,
  lastReviewReminderAt: null,
  sources: [
    "https://agilize.com.br/artigos/quanto-cobrar-como-desenvolvedor-pj",
    "https://projectcostestimator.com/blog/web-project-cost-index-2026",
    "https://websitesetup.org/website-cost/",
  ],
};

export const currencyFor = (language: string | undefined): "BRL" | "USD" =>
  !language || language === "pt" ? "BRL" : "USD";

export function getPricingReviewDate(pricing: OwnerPricing = BASELINE_PRICING): Date {
  return new Date(pricing.lastMarketReview.getTime() + pricing.reviewIntervalDays * DAY_MS);
}

export class PricingService {
  private async currentPricing(ownerId?: string): Promise<OwnerPricing> {
    // Rotas públicas não recebem ownerId: o portfólio tem um único dono.
    const owner = await prisma.owner.findFirst({
      where: ownerId ? { id: ownerId } : undefined,
      select: { pricing: true },
    });
    return owner?.pricing ?? BASELINE_PRICING;
  }

  async getBudgetRanges(language?: string) {
    const currency = currencyFor(language);
    const { budgetRanges } = await this.currentPricing();
    return { currency, ranges: budgetRanges[currency] };
  }

  async getPricing(ownerId: string) {
    const [pricing, answers] = await Promise.all([
      this.currentPricing(ownerId),
      prisma.lead.findMany({ where: { ownerId, budgetRange: { isSet: true } }, select: { budgetRange: true } }),
    ]);
    const leadBudgetStats: Record<string, number> = { r1: 0, r2: 0, r3: 0, r4: 0, unknown: 0 };
    for (const { budgetRange } of answers) {
      if (budgetRange) leadBudgetStats[budgetRange] = (leadBudgetStats[budgetRange] ?? 0) + 1;
    }
    const nextReviewAt = getPricingReviewDate(pricing);
    return { pricing: { ...pricing, nextReviewAt }, leadBudgetStats };
  }

  async updatePricing(ownerId: string, input: PricingInput) {
    const parsed = pricingSchema.safeParse(input);
    if (!parsed.success) throw new Exception(parsed.error.issues[0]?.message ?? "Faixas inválidas", 400);
    const current = await this.currentPricing(ownerId);
    await this.save(ownerId, { ...current, ...parsed.data, lastMarketReview: new Date() });
    return await this.getPricing(ownerId);
  }

  /** "Mantive os valores": renova o prazo da revisão sem mexer nas faixas. */
  async markReviewed(ownerId: string) {
    const current = await this.currentPricing(ownerId);
    await this.save(ownerId, { ...current, lastMarketReview: new Date() });
    return await this.getPricing(ownerId);
  }

  private async save(ownerId: string, pricing: OwnerPricing): Promise<void> {
    await prisma.owner.update({ where: { id: ownerId }, data: { pricing } });
  }
}
