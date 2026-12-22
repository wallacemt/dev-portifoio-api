import { type Request, type Response, Router } from "express";
import AuthPolice from "../middleware/authPolice";
import { McpTokenService } from "../services/mcpTokenService";
import errorFilter from "../utils/isCustomError";

export class McpTokenController {
  routerPrivate = Router();
  private tokenService = new McpTokenService();

  constructor() {
    this.routerPrivate.use(AuthPolice);
    this.routerPrivate.get("/", this.list.bind(this));
    this.routerPrivate.post("/create", this.create.bind(this));
    this.routerPrivate.delete("/:id/delete", this.revoke.bind(this));
  }

  async list(req: Request, res: Response) {
    try {
      res.status(200).json(await this.tokenService.list(req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async create(req: Request, res: Response) {
    try {
      const token = await this.tokenService.create(req.userId, req.body);
      res.setHeader("Cache-Control", "no-store");
      res.status(201).json({ message: "Token criado com sucesso", token });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async revoke(req: Request, res: Response) {
    try {
      await this.tokenService.revoke(req.params.id || "", req.userId);
      res.status(200).json({ message: "Token revogado com sucesso" });
    } catch (error) {
      errorFilter(error, res);
    }
  }
}
