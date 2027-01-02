import { prisma } from "../prisma/prismaClient";
import { getPricingReviewDate } from "./pricingService";
import { isUmamiConfigured, umamiGet } from "./umamiClient";

const VISITS_DAYS = 30;
const DAY_MS = 86_400_000;

const notificationDetails = {
  new_leads: { severity: "info", title: "Contatos novos", href: "/owner/leads" },
  pending_reviews: { severity: "info", title: "Avaliações pendentes", href: "/owner/reviews" },
  failed_translations: { severity: "error", title: "Traduções com falha", href: "/owner/translations" },
  failed_lead_notifications: { severity: "error", title: "Avisos de contato com falha", href: "/owner/leads" },
  overdue_certifications: { severity: "warning", title: "Certificações com prazo vencido", href: "/owner/education" },
  pricing_review_due: { severity: "warning", title: "Revisão de preços pendente", href: "/owner/account" },
} as const;

type NotificationType = keyof typeof notificationDetails;

export class AdminOverviewService {
  /** Falhas e fila de projetos ignorados não entram nos avisos. */
  private async translationFilter(ownerId: string, status: "pending" | "failed") {
    const ignored = await prisma.project.findMany({ where: { ownerId, ignoreAttention: true }, select: { id: true } });
    if (!ignored.length) return { status };
    return { status, OR: [{ entity: { not: "project" } }, { entityId: { notIn: ignored.map(({ id }) => id) } }] };
  }

  private async getPendingWork(ownerId: string) {
    const [owner, newLeads, pendingReviews, certifications, failedTranslations] = await Promise.all([
      prisma.owner.findUnique({ where: { id: ownerId }, select: { tagline: true, manifesto: true, availability: true, pricing: true } }),
      prisma.lead.aggregate({ where: { ownerId, status: "new" }, _count: true, _max: { createdAt: true } }),
      prisma.review.aggregate({ where: { ownerId, status: "pending" }, _count: true, _max: { createdAt: true } }),
      prisma.certification.findMany({
        where: { ownerId },
        select: { id: true, title: true, status: true, targetDate: true, expirationDate: true },
      }),
      this.translationFilter(ownerId, "failed").then((where) =>
        prisma.translation.aggregate({ where, _count: true, _max: { updatedAt: true } })
      ),
    ]);
    const now = new Date();
    const overdueCertifications = certifications.filter(
      ({ status, targetDate }) => status && status !== "obtained" && targetDate && targetDate < now
    );
    const nextReviewAt = getPricingReviewDate(owner?.pricing ?? undefined);
    return { owner, newLeads, pendingReviews, certifications, overdueCertifications, failedTranslations, nextReviewAt, now };
  }

  async getOverview(ownerId: string) {
    const [work, projects, pending] = await Promise.all([
      this.getPendingWork(ownerId),
      prisma.project.findMany({
        where: { ownerId },
        select: { id: true, title: true, activate: true, deployment: true, screenshots: true, umamiWebsiteId: true, ignoreAttention: true },
        orderBy: { createdAt: "desc" },
      }),
      this.translationFilter(ownerId, "pending").then((where) => prisma.translation.count({ where })),
    ]);
    const pick = <T extends { id: string; title: string }>(rows: T[]) => rows.map(({ id, title }) => ({ id, title }));
    const active = projects.filter(({ activate, ignoreAttention }) => activate && !ignoreAttention);
    const published = active.filter(({ deployment }) => deployment);
    const heroFields = ["tagline", "manifesto", "availability"] as const;

    return {
      newLeads: work.newLeads._count,
      pendingReviews: work.pendingReviews._count,
      projects: {
        total: projects.length,
        active: projects.filter(({ activate }) => activate).length,
        ignored: pick(projects.filter(({ ignoreAttention }) => ignoreAttention)),
        withoutDeployment: pick(active.filter(({ deployment }) => !deployment)),
        withoutScreenshots: pick(active.filter(({ screenshots }) => screenshots.length === 0)),
        withoutMetrics: isUmamiConfigured() ? pick(published.filter(({ umamiWebsiteId }) => !umamiWebsiteId)) : [],
      },
      heroMissing: heroFields.filter((field) => !work.owner?.[field]),
      translations: { pending, failed: work.failedTranslations._count },
      overdueCertifications: pick(work.overdueCertifications),
      pricingReviewDue: work.nextReviewAt < work.now,
    };
  }

  async getNotifications(ownerId: string) {
    const [work, failedNotices] = await Promise.all([
      this.getPendingWork(ownerId),
      // `createdAt`, não `updatedAt`: mudar a situação do contato não pode fazer o aviso voltar como novo.
      prisma.lead.aggregate({ where: { ownerId, notifyStatus: "failed" }, _count: true, _max: { createdAt: true } }),
    ]);
    const certificationDates = work.overdueCertifications.map(({ targetDate }) => targetDate);
    for (const { status, expirationDate } of work.certifications) {
      if ((!status || status === "obtained") && expirationDate && expirationDate < work.now) {
        certificationDates.push(expirationDate);
      }
    }
    const latestCertificationDate = certificationDates.reduce<Date | null>(
      (latest, date) => (date && (!latest || date > latest) ? date : latest),
      null
    );
    const sources: [NotificationType, number, Date | null][] = [
      ["new_leads", work.newLeads._count, work.newLeads._max.createdAt],
      ["pending_reviews", work.pendingReviews._count, work.pendingReviews._max.createdAt],
      ["failed_translations", work.failedTranslations._count, work.failedTranslations._max.updatedAt],
      ["failed_lead_notifications", failedNotices._count, failedNotices._max.createdAt],
      ["overdue_certifications", certificationDates.length, latestCertificationDate],
      ["pricing_review_due", 1, work.nextReviewAt < work.now ? work.nextReviewAt : null],
    ];
    return sources
      .flatMap(([type, count, date]) => {
        if (!date || count === 0) return [];
        const timestamp = date.toISOString();
        return [{ id: `${type}:${timestamp}:${count}`, type, ...notificationDetails[type], count, date: timestamp }];
      })
      .sort((a, b) => b.date.localeCompare(a.date));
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
