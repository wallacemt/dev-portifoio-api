import { type Request, type Response, Router } from "express";
import AuthPolice from "../middleware/authPolice";
import { TranslationAdminService } from "../services/translationAdminService";
import errorFilter from "../utils/isCustomError";
import { parseBody } from "../validations/projectInsightsValidation";
import { translationRetrySchema } from "../validations/translationValidation";

export class TranslationController {
  routerPrivate = Router();
  private service = new TranslationAdminService();

  constructor() {
    this.routerPrivate.use(AuthPolice);
    this.routerPrivate.get("/", this.getOverview.bind(this));
    this.routerPrivate.post("/retry", this.retry.bind(this));
  }

  async getOverview(req: Request, res: Response): Promise<void> {
    try {
      res.set("Cache-Control", "private, no-store");
      res.status(200).json(await this.service.getOverview(req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async retry(req: Request, res: Response): Promise<void> {
    try {
      const { entity, entityId } = parseBody(translationRetrySchema, req.body ?? {});
      const target = entity && entityId ? { entity, entityId } : undefined;
      res.status(200).json(await this.service.retry(req.userId, target));
    } catch (error) {
      errorFilter(error, res);
    }
  }
}
