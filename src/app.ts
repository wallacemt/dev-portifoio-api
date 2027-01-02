import cors from "cors";
import express, { type Application, type NextFunction, type Request, type Response } from "express";
import swaggerUi from "swagger-ui-express";
import { AnalyticsController } from "./controllers/analyticsController";
import { BriefingController } from "./controllers/briefingController";
import { AuthController } from "./controllers/authController";
import { BadgeController } from "./controllers/badgeController";
import { CertificationController } from "./controllers/certificationController";
import { FormationController } from "./controllers/formationController";
import { ExperienceController } from "./controllers/experienceController";
import { InterestController } from "./controllers/interestController";
import { LeadController } from "./controllers/leadController";
import { McpController } from "./controllers/mcpController";
import { McpTokenController } from "./controllers/mcpTokenController";
import { OperationsController } from "./controllers/operationsController";
import { OwnerController } from "./controllers/ownerController";
import { PortraitController } from "./controllers/portraitController";
import { ProjectController } from "./controllers/projectController";
import { ReviewController } from "./controllers/reviewController";
import { ServicesOwnerController } from "./controllers/servicesController";
import { SkillController } from "./controllers/skillController";
import { StatusController } from "./controllers/statusController";
import { startLeadNotifier } from "./notifications/leadNotifier";
import { TimelineController } from "./controllers/timelineController";
import { TranslationController } from "./controllers/translationController";
import { UploadController } from "./controllers/uploadController";
import { UtilisController } from "./controllers/utilisController";
import { swaggerSpec } from "./docs/swaggerConfiguration";
import { env } from "./env";
import { requestLogger } from "./middleware/requestLogger";
import { devDebugger } from "./utils/devDebugger";
import errorFilter from "./utils/isCustomError";

class App {
  app: Application;
  constructor() {
    this.app = express();
    this.config();
    this.routes();
    this.listen(env.PORT || 3000);
  }
  routes() {
    const briefing = new BriefingController();
    this.app.use("/api/briefings", briefing.routerPublic);
    this.app.use("/api/briefings", briefing.routerPrivate);
    this.app.use("/api/integrations/briefings", briefing.routerIntegration);
    this.app.get("/", (_req, res) => res.redirect("/docs"));
    this.app.use("/status", new StatusController().router);
    this.app.use("/auth", new AuthController().router);
    this.app.use("/owner", new OwnerController().routerPublic);
    this.app.use("/owner/private", new OwnerController().routerPrivate);
    this.app.use("/projects/private", new ProjectController().routerPrivate);
    this.app.use("/projects", new ProjectController().routerPublic);
    this.app.use("/leads/private", new LeadController().routerPrivate);
    this.app.use("/leads", new LeadController().routerPublic);
    this.app.use("/experiences/private", new ExperienceController().routerPrivate);
    this.app.use("/experiences", new ExperienceController().routerPublic);
    this.app.use("/interests/private", new InterestController().routerPrivate);
    this.app.use("/interests", new InterestController().routerPublic);
    this.app.use("/portraits/private", new PortraitController().routerPrivate);
    this.app.use("/portraits", new PortraitController().routerPublic);
    this.app.use("/reviews/private", new ReviewController().routerPrivate);
    this.app.use("/reviews", new ReviewController().routerPublic);
    this.app.use("/timeline", new TimelineController().routerPublic);
    this.app.use("/mcp-tokens/private", new McpTokenController().routerPrivate);
    this.app.use("/mcp", new McpController().router);
    this.app.use("/skills/private", new SkillController().routerPrivate);
    this.app.use("/skills", new SkillController().routerPublic);
    this.app.use("/formations/private", new FormationController().routerPrivate);
    this.app.use("/formations", new FormationController().routerPublic);
    this.app.use("/badges/private", new BadgeController().routerPrivate);
    this.app.use("/badges", new BadgeController().routerPublic);
    this.app.use("/certifications/private", new CertificationController().routerPrivate);
    this.app.use("/certifications", new CertificationController().routerPublic);
    this.app.use("/upload", new UploadController().router);
    this.app.use("/services", new ServicesOwnerController().routerPublic);
    this.app.use("/analytics/private", new AnalyticsController().routerPrivate);
    this.app.use("/operations/private", new OperationsController().routerPrivate);
    this.app.use("/translations/private", new TranslationController().routerPrivate);
    this.app.use("/utilis", new UtilisController().routerPublic);
    this.app.use(
      "/docs",
      swaggerUi.serve,
      swaggerUi.setup(swaggerSpec, {
        swaggerOptions: {
          validatorUrl: null,
          tryItOutEnabled: true,
          displayRequestDuration: true,
        },
      }),
    );
    this.app.use((_req, res, _next) => {
      res.status(404).json({ error: "Endpoint não encontrado", details: `Rota '${_req.url}' não encontrada!` });
    });
    // Erros do body parser chegam aqui; sem isto o Express responderia HTML.
    this.app.use((error: { type?: string }, _req: Request, res: Response, _next: NextFunction) => {
      if (error.type === "entity.too.large") {
        res.status(413).json({ error: "payload_too_large" });
      } else if (error.type === "entity.parse.failed") {
        res.status(400).json({ error: "JSON inválido" });
      } else {
        errorFilter(error, res);
      }
    });
  }
  config() {
    this.app.use(
      cors({
        origin: env.FRONTEND_URL,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
        exposedHeaders: ["Retry-After"],
      }),
    );
    this.app.use(requestLogger);
    // Antes do parser global: rota pública de escrita não aceita 15 MB.
    this.app.use(["/leads", "/reviews"], express.json({ limit: "32kb" }));
    this.app.use(express.json({ limit: "15mb" }));
  }
  listen(port: number | string) {
    startLeadNotifier();
    this.app.listen(port, () => {
     
      devDebugger(`Servidor rodando na porta ${port}`);
      devDebugger(`Acesse ${env.SELF_URL}`);

    });
  }
}

export default new App().app;
