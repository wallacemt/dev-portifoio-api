import { type Request, type Response, Router } from "express";
import AuthPolice from "../middleware/authPolice";
import { ProjectInsightsService } from "../services/projectInsightsService";
import { ProjectService } from "../services/projectService";
import { ProjectSuggestionService } from "../services/projectSuggestionService";
import type { CreateProject, ProjectFilter, UpdateProjec } from "../types/projects";

import { Exception } from "../utils/exception";
import errorFilter from "../utils/isCustomError";
import { analyticsRangeSchema } from "../validations/analyticsValidation";
import { parseBody, projectCaptureSchema, projectUmamiSchema } from "../validations/projectInsightsValidation";
import { projectAttentionSchema, projectFilterSchema } from "../validations/projectValidation";

/**
 * @swagger
 * tags:
 *   name: Projects
 *   description: Operações de CRUD para projetos do portfólio com funcionalidades de filtro, paginação e tradução automática
 */

export class ProjectController {
  routerPrivate: Router;
  routerPublic: Router;
  private projectService = new ProjectService();
  private projectSuggestionService = new ProjectSuggestionService();
  private projectInsightsService = new ProjectInsightsService();
  constructor() {
    this.routerPrivate = Router();
    this.routerPublic = Router();
    this.routesPublic();
    this.routesPrivate();
  }

  private routesPublic() {
    this.routerPublic.get("/owner/:ownerId", this.getAllProject.bind(this));
    this.routerPublic.get("/owner/:ownerId/techs", this.getAllTechs.bind(this));
  }
  private routesPrivate() {
    this.routerPrivate.use(AuthPolice);
    this.routerPrivate.post("/create", this.create.bind(this));
    this.routerPrivate.put("/:id/update", this.update.bind(this));
    this.routerPrivate.delete("/:id/delete", this.delete.bind(this));
    this.routerPrivate.put("/:id/handle-activate", this.handleActivate.bind(this));
    this.routerPrivate.put("/:id/attention", this.setAttention.bind(this));
    this.routerPrivate.get("/github/repos", this.getGithubRepos.bind(this));
    this.routerPrivate.get("/github/readme", this.getGithubReadme.bind(this));
    this.routerPrivate.get("/github/suggest", this.getGithubSuggestion.bind(this));
    this.routerPrivate.get("/umami/websites", this.getUmamiWebsites.bind(this));
    this.routerPrivate.get("/:id", this.getById.bind(this));
    this.routerPrivate.put("/:id/umami", this.configureUmami.bind(this));
    this.routerPrivate.get("/:id/metrics", this.getMetrics.bind(this));
    this.routerPrivate.post("/:id/capture", this.capture.bind(this));
    // this.routerPrivate.post("/upload-images", this.uploadImages.bind(this));
  }

  async getAllProject(req: Request, res: Response) {
    const { language } = req.query as { language?: string };

    const parseResult = projectFilterSchema.safeParse(req.query);

    if (parseResult.success) {
      const filters: ProjectFilter = parseResult.data;
      try {
        // Translated content, when it exists, is already merged in by
        // ProjectService.findAllProjects (applyTranslations) — this route
        // never calls the LLM (ADR-05, AC-15).
        const result = await this.projectService.findAllProjects(req.params.ownerId || "", filters, language);
        res.status(200).json(result);
      } catch (error) {
        errorFilter(error, res);
      }
    } else {
      res.status(400).json({ error: parseResult.error.issues.map((i) => i.message) });
    }
  }
  async create(req: Request, res: Response) {
    try {
      const project: CreateProject = req.body;
      project.ownerId = req.userId;
      project.lastUpdate = new Date();
      project.techs = project.techs.map((tech) => tech.toLowerCase());

      const projectCreated = await this.projectService.createProject(project);
      res.status(201).json({ message: "Projeto criado com sucesso", projectCreated });
    } catch (error) {
      errorFilter(error, res);
    }
  }
  async update(req: Request, res: Response) {
    try {
      const project: UpdateProjec = req.body;
      project.lastUpdate = new Date();
      const projectUpdated = await this.projectService.updateProject(project, req.params.id || "", req.userId);
      res.status(200).json({ message: "Projeto atualizado com sucesso", projectUpdated });
    } catch (error) {
      errorFilter(error, res);
    }
  }
  async delete(req: Request, res: Response) {
    try {
      await this.projectService.deleteProject(req.params.id || "");
      res.status(200).json({ message: "Projeto deletado com sucesso" });
    } catch (error) {
      errorFilter(error, res);
    }
  }
  async handleActivate(req: Request, res: Response) {
    try {
      const project = await this.projectService.handleActivateOrDesactivateProject(req.params.id || "", req.userId);
      res.status(200).json({ message: "Projeto atualizado com sucesso", project });
    } catch (error) {
      errorFilter(error, res);
    }
  }
  async setAttention(req: Request, res: Response) {
    try {
      const { ignore } = parseBody(projectAttentionSchema, req.body ?? {});
      res.status(200).json(await this.projectService.setIgnoreAttention(req.params.id || "", req.userId, ignore));
    } catch (error) {
      errorFilter(error, res);
    }
  }
  async getById(req: Request, res: Response) {
    try {
      res.status(200).json(await this.projectInsightsService.getProject(req.params.id || "", req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getUmamiWebsites(_req: Request, res: Response) {
    try {
      res.status(200).json(await this.projectInsightsService.listWebsites());
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async configureUmami(req: Request, res: Response) {
    try {
      const input = parseBody(projectUmamiSchema, req.body);
      const project = await this.projectInsightsService.configureUmami(req.params.id || "", req.userId, input);
      res.status(200).json({ message: "Umami do projeto atualizado", project });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getMetrics(req: Request, res: Response) {
    try {
      const range = parseBody(analyticsRangeSchema, req.query);
      res.status(200).json(await this.projectInsightsService.getMetrics(req.params.id || "", req.userId, range));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async capture(req: Request, res: Response) {
    try {
      const input = parseBody(projectCaptureSchema, req.body ?? {});
      const { project, captures } = await this.projectInsightsService.capture(req.params.id || "", req.userId, input);
      res.status(200).json({
        message: "Capturas atualizadas com sucesso",
        project,
        captures: captures.map(({ page, url }) => ({ page, url })),
      });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getAllTechs(req: Request, res: Response) {
    try {
      const result = await this.projectService.getAllTechs(req.params.ownerId || "");
      res.status(200).json(result);
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getGithubRepos(req: Request, res: Response) {
    try {
      const { username } = req.query as { username?: string };
      if (!username) throw new Exception("Informe o username do GitHub", 400);
      const repos = await this.projectSuggestionService.listRepos(username);
      res.status(200).json(repos);
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getGithubReadme(req: Request, res: Response) {
    try {
      const { username, repo } = req.query as { username?: string; repo?: string };
      if (!(username && repo)) throw new Exception("Informe o username e o repositório do GitHub", 400);
      const readme = await this.projectSuggestionService.getReadme(username, repo);
      res.status(200).json({ readme });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getGithubSuggestion(req: Request, res: Response) {
    try {
      const { username, repo } = req.query as { username?: string; repo?: string };
      if (!(username && repo)) throw new Exception("Informe o username e o repositório do GitHub", 400);
      const suggestion = await this.projectSuggestionService.suggest(username, repo, req.userId);
      res.status(200).json(suggestion);
    } catch (error) {
      errorFilter(error, res);
    }
  }

  // uploadImages(req: Request, res: Response) {
  //   try {
  //     const data = Buffer.from(req.file.image).toString("base64");
  //     //biome-ignore lint:test
  //     console.log(data);
  //     res.status(200);
  //   } catch (error) {
  //     errorFilter(error, res);
  //   }
  // }
}
