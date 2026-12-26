import { type Request, type Response, Router } from "express";
import { TranslationService } from "../services/aiService";
import { InstagramService } from "../services/instagramService";
import { UtilisService } from "../services/utilisService";
import { YoutubeService } from "../services/youtubeService";
import { getUiTexts } from "../i18n";
import errorFilter from "../utils/isCustomError";

const UI_TEXT_CONTEXTS = ["landing", "videos", "hero", "experience", "interests", "footer", "reviews", "pages", "contact"] as const;

function isUiTextContext(value: unknown): value is (typeof UI_TEXT_CONTEXTS)[number] {
  return UI_TEXT_CONTEXTS.some((context) => context === value);
}

/**
 * @swagger
 * tags:
 *   name: Utilis
 *   description: Rotas uteis para o sistema
 */
export class UtilisController {
  routerPublic: Router;
  utilisService = new UtilisService();
  youtubeService = YoutubeService();
  instagramService = new InstagramService();
  constructor() {
    this.routerPublic = Router();
    this.routesPublic();
  }
  private routesPublic() {
    this.routerPublic.get("/ui-texts", this.getUiTexts.bind(this));
    this.routerPublic.get("/navbar", this.getNavbarItens.bind(this));
    this.routerPublic.get("/languages", this.getlanguageOptions.bind(this));
    this.routerPublic.get("/ai-models", this.aiModels.bind(this));
    this.routerPublic.get("/youtube-videos", this.getYoutubeVideos.bind(this));
    this.routerPublic.get("/drawings", this.getDrawings.bind(this));
    this.routerPublic.get("/drawings/:id/image", this.getDrawingImage.bind(this));
  }

  getUiTexts(req: Request, res: Response) {
    const { context, language } = req.query;
    if (!isUiTextContext(context) || (language !== undefined && typeof language !== "string")) {
      res.status(400).json({ error: "Invalid UI text context or language" });
      return;
    }
    res.status(200).json(getUiTexts(context, language));
  }

  getNavbarItens(req: Request, res: Response) {
    const { language } = req.query as { language?: string };
    try {
      // Navbar labels come from the static i18n dictionary (ADR-01) — no
      // free-form user content here, so this route never calls the LLM.
      const navbar = this.utilisService.getNavbarItems(language);
      res.status(200).json(navbar);
    } catch (error) {
      errorFilter(error, res);
    }
  }

  getlanguageOptions(_req: Request, res: Response) {
    try {
      const languages = this.utilisService.getLeguageApiReferenceUrl();
      res.status(200).json(languages);
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async aiModels(_req: Request, res: Response) {
    try {
      res.json(await TranslationService.listModels()).status(200);
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getDrawings(_req: Request, res: Response) {
    try {
      res.status(200).json(await this.instagramService.list());
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getDrawingImage(req: Request, res: Response) {
    try {
      const { type, body } = await this.instagramService.image(req.params.id || "");
      // A foto de uma postagem não muda: quem já baixou não pede de novo.
      res.set({ "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" });
      res.status(200).send(body);
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async getYoutubeVideos(req: Request, res: Response) {
    try {
      const { limit } = req.query as { limit?: string };
      const videos = await this.youtubeService.listRecentVideos(limit ? Number(limit) : undefined);
      res.status(200).json(videos);
    } catch (error) {
      errorFilter(error, res);
    }
  }
}
