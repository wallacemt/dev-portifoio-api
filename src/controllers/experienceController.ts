import { type Request, type Response, Router } from "express";
import AuthPolice from "../middleware/authPolice";
import { ExperienceService } from "../services/experienceService";
import errorFilter from "../utils/isCustomError";

export class ExperienceController {
  routerPublic = Router();
  routerPrivate = Router();
  private experienceService = new ExperienceService();

  constructor() {
    this.routerPublic.get("/owner/:ownerId", this.findPublic.bind(this));

    this.routerPrivate.use(AuthPolice);
    this.routerPrivate.get("/", this.findAll.bind(this));
    this.routerPrivate.post("/create", this.create.bind(this));
    this.routerPrivate.put("/:id/update", this.update.bind(this));
    this.routerPrivate.delete("/:id/delete", this.delete.bind(this));
  }

  async findPublic(req: Request, res: Response) {
    try {
      const { language } = req.query as { language?: string };
      res.status(200).json(await this.experienceService.findPublic(req.params.ownerId || "", language));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async findAll(req: Request, res: Response) {
    try {
      res.status(200).json(await this.experienceService.findAll(req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async create(req: Request, res: Response) {
    try {
      const experience = await this.experienceService.create(req.userId, req.body);
      res.status(201).json({ message: "Experiência adicionada com sucesso", experience });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async update(req: Request, res: Response) {
    try {
      const experience = await this.experienceService.update(req.params.id || "", req.userId, req.body ?? {});
      res.status(200).json({ message: "Experiência atualizada com sucesso", experience });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async delete(req: Request, res: Response) {
    try {
      await this.experienceService.delete(req.params.id || "", req.userId);
      res.status(200).json({ message: "Experiência excluída com sucesso" });
    } catch (error) {
      errorFilter(error, res);
    }
  }
}
