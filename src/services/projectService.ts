import { ZodError } from "zod";
import { getUiTexts } from "../i18n";
import { ProjectRepository } from "../repository/projectRepository";
import { applyTranslations } from "../translation/applyTranslations";
import { enqueueTranslation, removeTranslations } from "../translation/enqueueTranslation";
import type { CreateProject, Project, ProjectFilter, ProjectWhere, UpdateProjec } from "../types/projects";
import { Exception } from "../utils/exception";
import { projectSchema, projectSchemaOptional } from "../validations/projectValidation";

import { galleryOf, optimizeCloudinary } from "../utils/cloudinaryTransform";
import { refreshLandingImage } from "./projectInsightsService";

/** A listagem põe a capa no início das capturas; o formulário que a leu não pode gravá-la como captura. */
function withoutCover<T extends { previewImage?: string; screenshots?: string[] }>(project: T): T {
  const { previewImage, screenshots } = project;
  return previewImage && screenshots ? { ...project, screenshots: galleryOf({ previewImage, screenshots }) } : project;
}

export class ProjectService {
  private projectRepository = new ProjectRepository();

  /**
   * Adds a `previewVideoUrl` field mirroring the first entry of `videos`.
   *
   * ponytail: temporary compat shim so frontends still reading the old
   * single-video field keep working; drop once the frontend consumes
   * `videos` directly (see dev-portifolio#33).
   */
  private withLegacyPreviewVideoUrl<T extends { videos: string[] }>(project: T): T & { previewVideoUrl: string | null } {
    return { ...project, previewVideoUrl: project.videos[0] ?? null };
  }

  isMostRecent(project: Project): boolean {
    const today = new Date();
    const lastUpdate = project.lastUpdate || project.createdAt;
    return lastUpdate.getFullYear() === today.getFullYear() && lastUpdate.getMonth() === today.getMonth();
  }

  /**
   * Discriminates which date label a project's card should show, without
   * baking any formatted/localized string into the payload (ADR-01, D-02).
   * The frontend picks the text for this key from its own i18n dictionary.
   */
  private dateLabelKey(project: Project): "updatedAt" | "addedAt" {
    return project.lastUpdate && project.lastUpdate.getDate() !== project.createdAt.getDate()
      ? "updatedAt"
      : "addedAt";
  }

  /**
   * Find all projects for a given owner, with filters
   *
   * @param ownerId - The ID of the owner
   * @param filters - The filters to apply
   * @returns A list of projects, and pagination metadata
   * @throws {Exception} If the owner ID is invalid
   */
  async findAllProjects(ownerId: string, filters: ProjectFilter, language?: string) {
    if (!ownerId || ownerId === ":ownerId") throw new Exception("ID de owner invalido", 400);
    const { page, limit, tech, activate, orderBy, search } = filters;
    const skip = (page - 1) * limit;
    const isAct = activate === undefined ? undefined : activate === "true";
    const where: ProjectWhere = {
      ownerId,
      ...(isAct !== undefined && { activate: isAct }),
      ...(tech && { techs: { has: tech.toLowerCase() } }),
      ...(search && {
        OR: [
          { title: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
        ],
      }),
    };

    const [fetchedProjects, total] = await Promise.all([
      this.projectRepository.findAllProjects(where, skip, limit, orderBy),
      this.projectRepository.countProjects(where),
    ]);
    // Merged here, on the flat entity, before the UI-shaping below turns
    // `description` into `{ title, content }` — merging any later would
    // overwrite that shape with a plain translated string (RF-02, ADR-05).
    const projects = await applyTranslations("project", fetchedProjects, language);
    const projectTexts = getUiTexts<{
      title: string;
      description: string;
      descriptionLabel: string;
      techsLabel: string;
      linksLabel: string;
      backendLabel: string;
      frontendLabel: string;
      deploymentLabel: string;
      skillsLabel: string;
      cta: string;
      isMostRecentText: string;
    }>("project", language);
    const texts = { title: projectTexts.title, description: projectTexts.description };
    const projectsFinalForm = await Promise.all(
      projects.map(async ({ umamiWebsiteId: _umami, stackName: _stack, containerNames: _containers, healthUrl: _health, ignoreAttention: _ignored, ...project }) => {
        const skills = await this.projectRepository.findHabilitiesWhereProject(project.id, ownerId);
        const reorderedScreenshots = [
          optimizeCloudinary(project.previewImage),
          ...galleryOf(project).map(optimizeCloudinary),
        ];

        return {
          ...this.withLegacyPreviewVideoUrl(project),
          previewImage: optimizeCloudinary(project.previewImage),
          logoUrl: optimizeCloudinary(project.logoUrl ?? null),
          landingImage: optimizeCloudinary(project.landingImage ?? null),
          isMostRecent: { isRecent: this.isMostRecent(project), text: projectTexts.isMostRecentText },
          screenshots: reorderedScreenshots,
          description: {
            title: projectTexts.descriptionLabel,
            content: project.description,
          },
          techs: {
            title: projectTexts.techsLabel,
            content: project.techs,
          },
          links: {
            title: projectTexts.linksLabel,
            content: {
              backend: { title: projectTexts.backendLabel, url: project.backend },
              frontend: { title: projectTexts.frontendLabel, url: project.frontend },
              deployment: { title: projectTexts.deploymentLabel, url: project.deployment },
            },
          },
          skills: {
            title: projectTexts.skillsLabel,
            content: skills,
          },
          cta: projectTexts.cta,

          dateLabelKey: this.dateLabelKey(project),
        };
      })
    );
    return {
      projects: projectsFinalForm,
      texts,
      meta: {
        page,
        limit,
        total,
        hasNextPage: skip + projects.length < total,
      },
    };
  }

  /**
   * Creates a new project in the repository.
   *
   * @param project - The project details to create, should adhere to the CreateProject schema.
   * @returns The created project.
   * @throws {Exception} If the project data is invalid or if there is an error during creation.
   */

  async createProject(project: CreateProject): Promise<Project> {
    try {
      const res = await this.projectRepository.createProject(withoutCover(projectSchema.parse(project)));
      await enqueueTranslation("project", res.id, res);
      refreshLandingImage(res);
      return this.withLegacyPreviewVideoUrl(res as Project);
    } catch (e) {
      if (e instanceof ZodError) {
        throw new Exception(e.issues?.[0]?.message || "Error for create project", 400);
      }
      throw new Exception("Informe os dados corretamente", 400);
    }
  }

  async updateProject(project: UpdateProjec, projectId: string, ownerId?: string): Promise<Project> {
    if (!projectId || projectId === ":id") throw new Exception("ID do projeto invalido", 400);
    const current = await this.projectRepository.findProjectById(projectId);
    if (!current || (ownerId !== undefined && current.ownerId !== ownerId)) {
      throw new Exception("Projeto não encontrado", 404);
    }
    try {
      const { ownerId: _fixed, ...data } = projectSchemaOptional.parse(project);
      // Landing nova: a captura antiga mostraria outra página.
      const moved = data.landing !== undefined && data.landing !== (current.landing ?? null);
      const patch = moved ? { ...withoutCover(data), landingImage: null } : withoutCover(data);
      const updated = await this.projectRepository.updateProject(patch, projectId);
      await enqueueTranslation("project", updated.id, updated);
      refreshLandingImage(updated);
      return this.withLegacyPreviewVideoUrl(updated as Project);
    } catch (e) {
      if (e instanceof ZodError) {
        throw new Exception(e.issues?.[0]?.message || "Error for update project", 400);
      }
      throw new Exception("Informe os dados corretamente", 400);
    }
  }

  async deleteProject(projectId: string): Promise<void> {
    if (!projectId || projectId === ":id") throw new Exception("ID do projeto invalido", 400);
    if (!(await this.projectRepository.findProjectById(projectId))) throw new Exception("Projeto não encontrado", 404);
    await this.projectRepository.deleteProject(projectId);
    await removeTranslations("project", projectId);
  }

  async handleActivateOrDesactivateProject(projectId: string, ownerId: string): Promise<Project> {
    if (!projectId || projectId === ":id") throw new Exception("ID do projeto invalido", 400);
    if ((await this.projectRepository.findProjectById(projectId))?.ownerId !== ownerId) {
      throw new Exception("Projeto não encontrado", 404);
    }
    return await this.projectRepository.handleActivateOrDesactivate(projectId);
  }

  /** Escreve só a marca: nada de `lastUpdate`, captura ou tradução, que mudariam o que o visitante vê. */
  async setIgnoreAttention(projectId: string, ownerId: string, ignore: boolean) {
    const count = /^[a-f\d]{24}$/i.test(projectId) ? await this.projectRepository.setIgnoreAttention(projectId, ownerId, ignore) : 0;
    if (!count) throw new Exception("Projeto não encontrado", 404);
    return { id: projectId, ignoreAttention: ignore };
  }

  async getAllTechs(ownerId: string) {
    if (!ownerId || ownerId === ":ownerId") throw new Exception("ID de owner invalido", 400);

    return await this.projectRepository.getAllTechsProjects(ownerId);
  }
}
