import { type Request, type Response, Router } from "express";
import { z } from "zod";
import AuthPolice from "../middleware/authPolice";
import { getOperationsOverview } from "../services/operationsService";
import errorFilter from "../utils/isCustomError";
import { parseBody } from "../validations/projectInsightsValidation";

const querySchema = z.object({
  refresh: z.enum(["true", "false"], { message: "Use true ou false em refresh" }).optional(),
});

export class OperationsController {
  routerPrivate = Router();

  constructor() {
    this.routerPrivate.use(AuthPolice);
    this.routerPrivate.get("/overview", this.getOverview);
  }

  async getOverview(req: Request, res: Response): Promise<void> {
    try {
      const { refresh } = parseBody(querySchema, req.query);
      res.set("Cache-Control", "private, no-store");
      res.status(200).json(await getOperationsOverview(req.userId, refresh === "true"));
    } catch (error) {
      errorFilter(error, res);
    }
  }
}
