import { type Request, type Response, Router } from "express";
import AuthPolice from "../middleware/authPolice";
import { LeadService } from "../services/leadService";
import { clientIp } from "../utils/clientIp";
import { Exception } from "../utils/exception";
import errorFilter from "../utils/isCustomError";
import { leadBatchStatusSchema, leadListSchema, leadStatusSchema } from "../validations/leadValidation";
import { parseOwnerList } from "../validations/ownerListValidation";

function sendError(error: unknown, res: Response) {
  const retryAfter = error instanceof Exception ? error.details?.retryAfter : undefined;
  if (retryAfter) res.setHeader("Retry-After", String(retryAfter));
  errorFilter(error, res);
}

export class LeadController {
  routerPublic = Router();
  routerPrivate = Router();
  private leadService = new LeadService();

  constructor() {
    this.routerPublic.post("/", this.create.bind(this));
    this.routerPublic.put("/enrich", this.enrich.bind(this));
    this.routerPublic.get("/budget-ranges", this.budgetRanges.bind(this));

    this.routerPrivate.use(AuthPolice);
    this.routerPrivate.get("/", this.list.bind(this));
    this.routerPrivate.get("/stats", this.stats.bind(this));
    this.routerPrivate.delete("/by-email", this.deleteByEmail.bind(this));
    this.routerPrivate.get("/:id", this.findById.bind(this));
    this.routerPrivate.put("/status/batch", this.updateBatchStatus.bind(this));
    this.routerPrivate.put("/:id/status", this.updateStatus.bind(this));
    this.routerPrivate.put("/:id/retain", this.retain.bind(this));
    this.routerPrivate.post("/:id/resend-notification", this.resendNotification.bind(this));
    this.routerPrivate.delete("/:id/delete", this.delete.bind(this));
  }

  async create(req: Request, res: Response) {
    try {
      res.status(201).json({ ok: true, ...(await this.leadService.create(req.body, clientIp(req))) });
    } catch (error) {
      sendError(error, res);
    }
  }

  async enrich(req: Request, res: Response) {
    try {
      await this.leadService.enrich(req.body, clientIp(req));
      res.status(200).json({ ok: true });
    } catch (error) {
      sendError(error, res);
    }
  }

  async budgetRanges(req: Request, res: Response) {
    try {
      const { language } = req.query;
      res.status(200).json(await this.leadService.getBudgetRanges(typeof language === "string" ? language : undefined));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async list(req: Request, res: Response) {
    try {
      res.status(200).json(await this.leadService.list(req.userId, parseOwnerList(leadListSchema, req.query)));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async stats(req: Request, res: Response) {
    try {
      res.status(200).json(await this.leadService.stats(req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async findById(req: Request, res: Response) {
    try {
      res.status(200).json(await this.leadService.findById(req.params.id || "", req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async updateStatus(req: Request, res: Response) {
    try {
      const parsed = leadStatusSchema.safeParse(req.body);
      if (!parsed.success) throw new Exception(parsed.error.issues[0]?.message ?? "Status inválido", 400);
      const lead = await this.leadService.updateStatus(req.params.id || "", req.userId, parsed.data);
      res.status(200).json({ message: "Lead atualizado com sucesso", lead });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async updateBatchStatus(req: Request, res: Response) {
    try {
      const parsed = leadBatchStatusSchema.safeParse(req.body);
      if (!parsed.success) throw new Exception("Lote de status inválido", 400);
      res.status(200).json(await this.leadService.updateBatchStatus(req.userId, parsed.data));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async retain(req: Request, res: Response) {
    try {
      const lead = await this.leadService.retain(req.params.id || "", req.userId);
      res.status(200).json({ message: "Lead retido por mais 12 meses", lead });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async resendNotification(req: Request, res: Response) {
    try {
      const lead = await this.leadService.resendNotification(req.params.id || "", req.userId);
      res.status(200).json({ message: "Envio refeito", lead });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async delete(req: Request, res: Response) {
    try {
      await this.leadService.delete(req.params.id || "", req.userId);
      res.status(200).json({ message: "Lead excluído com sucesso" });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async deleteByEmail(req: Request, res: Response) {
    try {
      res.status(200).json({ deleted: await this.leadService.deleteByEmail(req.body?.email, req.userId) });
    } catch (error) {
      errorFilter(error, res);
    }
  }
}
