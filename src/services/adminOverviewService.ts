import { prisma } from "../prisma/prismaClient";
import { PricingService } from "./pricingService";
import { isUmamiConfigured, umamiGet } from "./umamiClient";

const VISITS_DAYS = 30;
const DAY_MS = 86_400_000;

/** O que o dono precisa resolver; o painel mostra só o que não está vazio. */
export class AdminOverviewService {
  private pricing = new PricingService();

  async getOverview(ownerId: string) {
    const [owner, newLeads, pendingReviews, projects, certifications, pending, failed, { pricing }] = await Promise.all([
      prisma.owner.findUnique({ where: { id: ownerId } }),
      prisma.lead.count({ where: { ownerId, status: "new" } }),
      prisma.review.count({ where: { ownerId, status: "pending" } }),
      prisma.project.findMany({
        where: { ownerId },
        select: { id: true, title: true, activate: true, deployment: true, screenshots: true, umamiWebsiteId: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.certification.findMany({ where: { ownerId }, select: { id: true, title: true, status: true, targetDate: true } }),
      prisma.translation.count({ where: { status: "pending" } }),
      prisma.translation.count({ where: { status: "failed" } }),
      this.pricing.getPricing(ownerId),
    ]);
    const now = new Date();
    const pick = <T extends { id: string; title: string }>(rows: T[]) => rows.map(({ id, title }) => ({ id, title }));
    const active = projects.filter(({ activate }) => activate);
    const published = active.filter(({ deployment }) => deployment);
    const heroFields = ["tagline", "manifesto", "availability", "heroHighlight"] as const;

    return {
      newLeads,
      pendingReviews,
      projects: {
        total: projects.length,
        active: active.length,
        withoutDeployment: pick(active.filter(({ deployment }) => !deployment)),
        withoutScreenshots: pick(active.filter(({ screenshots }) => screenshots.length === 0)),
        withoutMetrics: isUmamiConfigured() ? pick(published.filter(({ umamiWebsiteId }) => !umamiWebsiteId)) : [],
      },
      heroMissing: heroFields.filter((field) => !owner?.[field]),
      translations: { pending, failed },
      overdueCertifications: pick(
        certifications.filter(({ status, targetDate }) => status && status !== "obtained" && targetDate && targetDate < now)
      ),
      pricingReviewDue: pricing.nextReviewAt < now,
    };
  }

  /** Visitantes dos últimos 30 dias por projeto. Projeto sem Umami, ou que falhou, fica de fora. */
  async getProjectVisits(ownerId: string): Promise<Record<string, number>> {
    if (!isUmamiConfigured()) return {};
    const projects = await prisma.project.findMany({ where: { ownerId }, select: { id: true, umamiWebsiteId: true } });
    const endAt = Date.now();
    const range = { startAt: endAt - VISITS_DAYS * DAY_MS, endAt };
    const visits = await Promise.all(
      projects.map(async ({ id, umamiWebsiteId }) => {
        if (!umamiWebsiteId) return null;
        try {
          const { visitors } = await umamiGet<{ visitors: number | string }>(`/websites/${umamiWebsiteId}/stats`, range);
          return [id, Number(visitors) || 0] as const;
        } catch {
          return null;
        }
      })
    );
    return Object.fromEntries(visits.filter((entry) => entry !== null));
  }
}
