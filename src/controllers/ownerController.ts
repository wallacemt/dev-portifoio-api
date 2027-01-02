import { turnstilePolice } from '../middleware/turnstilePolice';
import { TURNSTILE_ACTIONS } from '../utils/turnstile';
import { type Request, type Response, Router } from 'express';
import AuthPolice from '../middleware/authPolice';
import { OwnerService } from '../services/ownerService';
import type {
 OwnerDataOptionalRequest,

} from '../types/owner';

import { AdminOverviewService } from '../services/adminOverviewService';
import { PricingService } from '../services/pricingService';
import errorFilter from '../utils/isCustomError';

/**
 * @swagger
 * tags:
 *   name: Owner
 *   description: Operações de atualização de informação do Owner
 */
export class OwnerController {
   routerPrivate: Router;
   routerPublic: Router;
  private ownerService: OwnerService = new OwnerService();
  private pricingService = new PricingService();
  private overviewService = new AdminOverviewService();

  constructor() {
    this.routerPrivate = Router();
    this.routerPublic = Router();
    this.routesPublic();
    this.routesPrivate();
  }

  private routesPublic() {
    this.routerPublic.get('/:ownerId', this.getOwner.bind(this));
    this.routerPublic.post(
      '/:ownerId/verify-secret-word',
      turnstilePolice(TURNSTILE_ACTIONS.ownerSecret),
      this.postverifySecretWord.bind(this)
    );
  }
  private routesPrivate() {
    this.routerPrivate.use(AuthPolice);
    this.routerPrivate.put('/update', this.update.bind(this));
    this.routerPrivate.post('/set-secret-word', this.postSecretWord.bind(this));
    this.routerPrivate.get('/analysis', this.getOwnerAnalysis.bind(this));
    this.routerPrivate.get('/overview', this.getOverview.bind(this));
    this.routerPrivate.get('/notifications', this.getNotifications.bind(this));
    this.routerPrivate.get('/project-visits', this.getProjectVisits.bind(this));
    this.routerPrivate.get('/pricing', this.getPricing.bind(this));
    this.routerPrivate.put('/pricing', this.updatePricing.bind(this));
    this.routerPrivate.put('/pricing/reviewed', this.markPricingReviewed.bind(this));
    this.routerPrivate.get('/ai-config', this.getAiConfig.bind(this));
    this.routerPrivate.patch('/ai-config', this.updateAiConfig.bind(this));
  }

   async getOwner(req: Request, res: Response) {
    const { language } = req.query as { language?: string };
    try {
      // Translated `about`/`occupation`, when they exist, are already merged
      // in by OwnerService.getOwner (applyTranslations) — this route never
      // calls the LLM (ADR-05, AC-15).
      const owner = await this.ownerService.getOwner(req.params.ownerId || "", language);
      res.status(200).json(owner);
    } catch (error) {
      errorFilter(error, res);
    }
  }

   async update(req: Request, res: Response) {
    try {
      const ownerData: OwnerDataOptionalRequest = req.body;
      if (ownerData.birthDate) {
        ownerData.birthDate = new Date(ownerData.birthDate);
      }
      const ownerUpdated = await this.ownerService.updateOwner(
        ownerData,
        req.userId
      );
      res
        .status(200)
        .json({ message: 'Owner atualizado com sucesso', ownerUpdated });
    } catch (error) {
      errorFilter(error, res);
    }
  }

   async postSecretWord(req: Request, res: Response) {
    try {
      const { secretWord } = req.body;
      await this.ownerService.setSecretWord(req.userId, secretWord);
      res
        .status(200)
        .json({ message: 'Palavra secreta cadastrada com sucesso' });
    } catch (error) {
      errorFilter(error, res);
    }
  }

   async postverifySecretWord(req: Request, res: Response) {
    try {
      const { secretWord } = req.body;
      const result = await this.ownerService.verifySecretWord(
        req.params.ownerId || "",
        secretWord
      );
      res
        .status(result.status)
        .json({
          message: 'Palavra secreta verificada com sucesso',
          status: result.status,
          isValid: result.isValid,
        });
    } catch (error) {
      errorFilter(error, res);
    }
  }

   async getOwnerAnalysis(req: Request, res: Response) {
    try {
      const analysis = await this.ownerService.getOwnerAnalysis(req.userId);
      res.status(200).json(analysis);
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getOverview(req: Request, res: Response) {
    try {
      res.status(200).json(await this.overviewService.getOverview(req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getNotifications(req: Request, res: Response) {
    try {
      res.set("Cache-Control", "private, no-store");
      res.status(200).json(await this.overviewService.getNotifications(req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getProjectVisits(req: Request, res: Response) {
    try {
      res.status(200).json(await this.overviewService.getProjectVisits(req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getPricing(req: Request, res: Response) {
    try {
      res.status(200).json(await this.pricingService.getPricing(req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async updatePricing(req: Request, res: Response) {
    try {
      res.status(200).json(await this.pricingService.updatePricing(req.userId, req.body));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async markPricingReviewed(req: Request, res: Response) {
    try {
      res.status(200).json(await this.pricingService.markReviewed(req.userId));
    } catch (error) {
      errorFilter(error, res);
    }
  }

   async getAiConfig(req: Request, res: Response) {
    try {
      const config = await this.ownerService.getAiConfig(req.userId);
      res.status(200).json(config);
    } catch (error) {
      errorFilter(error, res);
    }
  }

   async updateAiConfig(req: Request, res: Response) {
    try {
      const { model } = req.body as { model?: string };
      const config = await this.ownerService.updateAiConfig(req.userId, model || '');
      res.status(200).json({ message: 'Modelo de IA atualizado com sucesso', ...config });
    } catch (error) {
      errorFilter(error, res);
    }
  }
}
