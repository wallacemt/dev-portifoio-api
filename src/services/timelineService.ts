import type { certification, formation, project } from "@prisma/client";
import { getUiTexts, SUPPORTED_LANGUAGES } from "../i18n";
import { prisma } from "../prisma/prismaClient";
import { applyTranslations } from "../translation/applyTranslations";
import { cachedJson } from "../utils/cachedJson";
import { Exception } from "../utils/exception";
import { showsInTimeline, toMonth } from "../utils/timelineRules";
import type { TimelineQuery } from "../validations/timelineValidation";
import { toExperienceView } from "./experienceService";

const CACHE_TTL = 60;
const LANDING_LIMIT = 5;
const OBJECT_ID = /^[a-f\d]{24}$/i;

export interface TimelineItem {
  kind: "experience" | "project" | "milestone";
  source: "experience" | "formation" | "certification";
  id: string;
  title: string;
  subtitle?: string | null;
  type?: string;
  modality?: string | null;
  /** "YYYY-MM"; null só em marco projetado sem previsão. */
  start: string | null;
  /** null = atual, em desenvolvimento ou projetado. */
  end: string | null;
  description?: string;
  highlights?: string[];
  techs?: string[];
  featured?: boolean;
  project?: { id: string; deploymentUrl: string | null; repoUrl: string | null };
  credentialUrl?: string | null;
  status?: string;
  projected?: true;
  targetDate?: string | null;
}

function rank(item: TimelineItem): number {
  if (item.projected) return 0;
  return item.end === null ? 1 : 2;
}
const PROJECTED_ORDER = ["in_progress", "planned"];

/** Projetados, depois atuais (início mais recente), depois encerrados (fim mais recente) — ADR-13. */
export function compareTimeline(a: TimelineItem, b: TimelineItem): number {
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (a.projected) {
    return (
      PROJECTED_ORDER.indexOf(a.status ?? "") - PROJECTED_ORDER.indexOf(b.status ?? "") ||
      (a.targetDate ?? "9999").localeCompare(b.targetDate ?? "9999")
    );
  }
  const date = (item: TimelineItem) => item.end ?? item.start ?? "";
  return date(b).localeCompare(date(a)) || (b.start ?? "").localeCompare(a.start ?? "") || a.id.localeCompare(b.id);
}

function fromCertification(row: certification): TimelineItem {
  const status = row.status ?? "obtained";
  const base = { kind: "milestone", source: "certification", id: row.id, title: row.title, subtitle: row.issuer, description: row.description, status } as const;
  if (status !== "obtained") {
    const targetDate = row.targetDate ? toMonth(row.targetDate) : null;
    return { ...base, start: targetDate, end: null, projected: true, targetDate };
  }
  const issued = row.issueDate ? toMonth(row.issueDate) : null;
  return { ...base, start: issued, end: issued, credentialUrl: row.credentialUrl };
}

function fromFormation(row: formation): TimelineItem {
  return {
    kind: "milestone",
    source: "formation",
    id: row.id,
    title: row.title,
    subtitle: row.institution,
    type: row.type,
    description: row.description,
    start: toMonth(row.initialDate),
    end: row.concluded ? toMonth(row.endDate) : null,
    credentialUrl: row.certificationUrl,
  };
}

/** Destaques do dono ou, sem nenhum, experiências + projetos atuais até completar 5. */
export function landingItems(items: TimelineItem[]): TimelineItem[] {
  const entries = items.filter(({ kind }) => kind !== "milestone");
  const featured = entries.filter((item) => item.featured);
  const pool = featured.length
    ? featured
    : [
        ...entries.filter(({ kind }) => kind === "experience"),
        ...entries.filter(({ kind, end }) => kind === "project" && end === null),
      ];
  return pool.slice(0, LANDING_LIMIT).sort(compareTimeline);
}

export class TimelineService {
  async getTimeline(ownerId: string, { language, view, kinds }: TimelineQuery) {
    if (!OBJECT_ID.test(ownerId)) throw new Exception("ID de owner inválido", 400);
    // Idioma desconhecido vira pt: não pode criar entradas de cache à vontade.
    const lang = language && SUPPORTED_LANGUAGES.includes(language) ? language : "pt";
    const items = await cachedJson(`timeline:${ownerId}:${lang}`, CACHE_TTL, () => this.loadItems(ownerId, lang));
    const texts = getUiTexts("experience", lang);

    if (view === "landing") {
      const certifications = items.filter(({ source }) => source === "certification");
      return {
        items: landingItems(items),
        milestone: certifications.find(({ projected }) => !projected) ?? null,
        upcoming: certifications.find(({ status }) => status === "in_progress") ?? null,
        texts,
      };
    }
    return { items: kinds ? items.filter(({ kind }) => kinds.includes(kind)) : items, texts };
  }

  private async loadItems(ownerId: string, language: string): Promise<TimelineItem[]> {
    const [experiences, formations, certifications] = await Promise.all([
      prisma.experience.findMany({ where: { ownerId, active: true } }),
      prisma.formation.findMany({ where: { ownerId } }),
      prisma.certification.findMany({ where: { ownerId } }),
    ]);
    const projectIds = experiences.flatMap(({ projectId }) => projectId ?? []);
    const [projects, translatedExperiences, translatedFormations, translatedCertifications] = await Promise.all([
      projectIds.length ? prisma.project.findMany({ where: { id: { in: projectIds }, activate: true } }) : [],
      applyTranslations("experience", experiences, language),
      applyTranslations("formation", formations.filter((row) => showsInTimeline("formation", row)), language),
      applyTranslations("certification", certifications.filter((row) => showsInTimeline("certification", row)), language),
    ]);
    const projectById = new Map<string, project>(projects.map((row) => [row.id, row]));

    return [
      ...translatedExperiences.map((row): TimelineItem => {
        const { id, type, role, org, modality, start, end, description, highlights, techs, featured } = toExperienceView(row);
        const linked = row.projectId ? projectById.get(row.projectId) : undefined;
        return {
          kind: type === "project" ? "project" : "experience",
          source: "experience",
          id, type, title: role, subtitle: org, modality, start, end, description, highlights, techs, featured,
          ...(linked && {
            project: { id: linked.id, deploymentUrl: linked.deployment, repoUrl: linked.frontend ?? linked.backend },
          }),
        };
      }),
      ...translatedFormations.map(fromFormation),
      ...translatedCertifications.map(fromCertification),
    ].sort(compareTimeline);
  }
}
