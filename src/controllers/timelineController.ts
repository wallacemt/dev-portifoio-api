import { type Request, type Response, Router } from "express";
import { TimelineService } from "../services/timelineService";
import errorFilter from "../utils/isCustomError";
import { parseOwnerList } from "../validations/ownerListValidation";
import { timelineQuerySchema } from "../validations/timelineValidation";

export class TimelineController {
  routerPublic = Router();
  private timelineService = new TimelineService();

  constructor() {
    this.routerPublic.get("/owner/:ownerId", this.getTimeline.bind(this));
  }

  async getTimeline(req: Request, res: Response) {
    try {
      const query = parseOwnerList(timelineQuerySchema, req.query);
      res.status(200).json(await this.timelineService.getTimeline(req.params.ownerId || "", query));
    } catch (error) {
      errorFilter(error, res);
    }
  }
}
