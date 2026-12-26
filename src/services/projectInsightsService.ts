import type { project } from "@prisma/client";
import { env } from "../env";
import { prisma } from "../prisma/prismaClient";
import type { AnalyticsFilters } from "../types/analytics";
import { galleryOf, originalCloudinary } from "../utils/cloudinaryTransform";
import { Exception } from "../utils/exception";
import { resolvePublicPage } from "../utils/publicUrl";
import type { ProjectCaptureInput, ProjectUmamiInput } from "../validations/projectInsightsValidation";
import { AnalyticsService } from "./analyticsService";
import { isScreenshotConfigured, takeScreenshot } from "./screenshotClient";
import { isUmamiConfigured, umamiGet, umamiPost } from "./umamiClient";
import { UploadService } from "./uploadService";

const OBJECT_ID = /^[a-f\d]{24}$/i;
const MAX_SCREENSHOTS = 12;

interface UmamiWebsite {
  id: string;
  name: string;
  domain: string | null;
}

export interface ProjectCapture {
  page: string;
  url: string;
  image: Buffer;
}

function umamiSnippet(websiteId: string): string {
  const script = env.UMAMI_SCRIPT_URL || new URL("/script.js", env.UMAMI_API_URL).href;
  return `<script defer src="${script}" data-website-id="${websiteId}"></script>`;
}

/** Projeto do ponto de vista do admin: registro cru, métricas do Umami e capturas de tela. */
export class ProjectInsightsService {
  private analytics = new AnalyticsService();
  private uploads = new UploadService();

  async getProject(id: string, ownerId: string) {
    return this.toView(await this.findOwned(id, ownerId));
  }

  async listWebsites(): Promise<UmamiWebsite[]> {
    const { data } = await umamiGet<{ data: UmamiWebsite[] }>("/websites", { includeTeams: "true", pageSize: 100 });
    return data.map(({ id, name, domain }) => ({ id, name, domain }));
  }

  async configureUmami(id: string, ownerId: string, input: ProjectUmamiInput) {
    const current = await this.findOwned(id, ownerId);
    const umamiWebsiteId = await this.resolveWebsiteId(current, input);
    return this.toView(await prisma.project.update({ where: { id }, data: { umamiWebsiteId } }));
  }

  private async resolveWebsiteId(current: project, input: ProjectUmamiInput): Promise<string | null> {
    if (input.action === "unlink") return null;
    if (input.action === "link") {
      if (!(await this.listWebsites()).some(({ id }) => id === input.websiteId)) {
        throw new Exception("Website não encontrado no Umami", 400);
      }
      return input.websiteId;
    }
    if (current.umamiWebsiteId) throw new Exception("O projeto já tem um website no Umami", 409);
    const domain = new URL(this.siteOf(current)).hostname;
    const website = await umamiPost<UmamiWebsite>("/websites", { name: current.title, domain });
    return website.id;
  }

  async getMetrics(id: string, ownerId: string, range: AnalyticsFilters) {
    const { umamiWebsiteId } = await this.findOwned(id, ownerId);
    if (!umamiWebsiteId) throw new Exception("Configure o Umami do projeto para ver as métricas", 409);
    return await this.analytics.getAnalytics(ownerId, range, umamiWebsiteId);
  }

  async capture(id: string, ownerId: string, input: ProjectCaptureInput) {
    const current = await this.findOwned(id, ownerId);
    if (input.target === "landing") {
      const capture = await this.captureLanding(current);
      return { project: this.toView(await this.findOwned(id, ownerId)), captures: [capture] };
    }
    const site = this.siteOf(current);
    const kept = input.mode === "replace" ? [] : current.screenshots;
    if (input.target === "screenshots" && kept.length + input.paths.length > MAX_SCREENSHOTS) {
      throw new Exception(`O projeto pode ter no máximo ${MAX_SCREENSHOTS} capturas`, 400);
    }
    const captures = await this.captureSite(site, input);

    const urls = captures.map(({ url }) => url);
    const [cover = current.previewImage] = urls;
    const updated = await prisma.project.update({
      where: { id },
      data: input.target === "preview" ? { previewImage: cover } : { screenshots: [...kept, ...urls] },
    });
    return { project: this.toView(updated), captures };
  }

  /** Fotografa a landing para a tela do computador do site. */
  async captureLanding({ id, landing }: Pick<project, "id" | "landing">): Promise<ProjectCapture> {
    if (!landing) throw new Exception("O projeto não tem um link de landing", 409);
    const [capture] = await this.captureSite(landing, { paths: [landing], viewport: "desktop", fullPage: false });
    if (!capture) throw new Exception("Não foi possível capturar a página", 502);
    // Se o link mudou durante a captura, a imagem já é de outra página.
    await prisma.project.updateMany({ where: { id, landing }, data: { landingImage: capture.url } });
    return capture;
  }

  /** Abre as páginas do site e envia as imagens ao Cloudinary, sem tocar em nenhum projeto. */
  async captureSite(site: string, options: Pick<ProjectCaptureInput, "paths" | "viewport" | "fullPage">) {
    const pages = await Promise.all(options.paths.map((path) => resolvePublicPage(site, path)));
    const captures: ProjectCapture[] = [];
    for (const page of pages) {
      // biome-ignore lint/nursery/noAwaitInLoop: uma aba por vez — o Chromium divide a memória da VPS com a API.
      const image = await takeScreenshot(page, options);
      const { url } = await this.uploads.uploadFile(`data:image/jpeg;base64,${image.toString("base64")}`, {
        folder: "portifolio/projects",
        resourceType: "image",
      });
      captures.push({ page, url, image });
    }
    return captures;
  }

  private siteOf({ deployment }: project): string {
    if (!(deployment && URL.canParse(deployment))) throw new Exception("O projeto não tem um link de deploy válido", 409);
    return deployment;
  }

  private toView(row: project) {
    const configured = isUmamiConfigured();
    return {
      ...row,
      previewImage: originalCloudinary(row.previewImage),
      logoUrl: row.logoUrl && originalCloudinary(row.logoUrl),
      screenshots: galleryOf(row),
      umami: {
        configured,
        websiteId: row.umamiWebsiteId,
        snippet: configured && row.umamiWebsiteId ? umamiSnippet(row.umamiWebsiteId) : null,
      },
      captureAvailable: isScreenshotConfigured(),
    };
  }

  private async findOwned(id: string, ownerId: string): Promise<project> {
    const row = OBJECT_ID.test(id) ? await prisma.project.findFirst({ where: { id, ownerId } }) : null;
    if (!row) throw new Exception("Projeto não encontrado", 404);
    return row;
  }
}

/** Depois de salvar, sem fazer o dono esperar: enquanto não houver captura, o site mostra a capa. */
export function refreshLandingImage(row: Pick<project, "id" | "landing" | "landingImage">): void {
  if (!row.landing || row.landingImage || !isScreenshotConfigured()) return;
  new ProjectInsightsService().captureLanding(row).catch((error) => {
    // biome-ignore lint/suspicious/noConsole: em produção, é o único aviso de que a captura falhou.
    console.warn("[landing] captura falhou:", error instanceof Error ? error.message : "erro desconhecido");
  });
}
