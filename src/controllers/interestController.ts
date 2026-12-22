import { type Request, type Response, Router } from "express";
import AuthPolice from "../middleware/authPolice";
import { InterestService } from "../services/interestService";
import errorFilter from "../utils/isCustomError";

export class InterestController {
  routerPublic = Router();
  routerPrivate = Router();
  private interestService = new InterestService();

  constructor() {
    this.routerPublic.get("/owner/:ownerId", this.findPublic.bind(this));

    this.routerPrivate.use(AuthPolice);
    this.routerPrivate.get("/", this.findAll.bind(this));
    this.routerPrivate.post("/create", this.create.bind(this));
    this.routerPrivate.put("/reorder", this.reorder.bind(this));
    this.routerPrivate.put("/:id/update", this.update.bind(this));
    this.routerPrivate.delete("/:id/delete", this.delete.bind(this));
  }

  async findPublic(req: Request, res: Response) {
    try {
      const { language } = req.query as { language?: string };
      res.status(200).json(await this.interestService.findPublic(req.params.ownerId || "", language));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async findAll(req: Request, res: Response) {
    try {
      res.status(200).json(await this.interestService.findAll(req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async create(req: Request, res: Response) {
    try {
      const interest = await this.interestService.create(req.userId, req.body);
      res.status(201).json({ message: "Interesse adicionado com sucesso", interest });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async update(req: Request, res: Response) {
    try {
      const interest = await this.interestService.update(req.params.id || "", req.userId, req.body ?? {});
      res.status(200).json({ message: "Interesse atualizado com sucesso", interest });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async reorder(req: Request, res: Response) {
    try {
      await this.interestService.reorder(req.userId, req.body);
      res.status(200).json({ message: "Ordem atualizada com sucesso" });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async delete(req: Request, res: Response) {
    try {
      await this.interestService.delete(req.params.id || "", req.userId);
      res.status(200).json({ message: "Interesse excluído com sucesso" });
    } catch (error) {
      errorFilter(error, res);
    }
  }
}
