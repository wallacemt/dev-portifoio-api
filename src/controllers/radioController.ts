import express, { type NextFunction, type Request, type Response, Router } from "express";
import AuthPolice from "../middleware/authPolice";
import { announcerService } from "../services/announcerService";
import { radioService } from "../services/radioService";
import { clientIp } from "../utils/clientIp";
import errorFilter from "../utils/isCustomError";

const AUDIO_BODY = express.raw({ type: ["audio/*", "video/mp4", "application/octet-stream"], limit: "40mb" });

async function onlyAgent(req: Request, res: Response, next: NextFunction) {
  try {
    const [, token] = /^Bearer (radio_[\w-]+)$/.exec(req.headers.authorization ?? "") ?? [];
    if (token && (await radioService.isAgent(token))) return next();
    res.status(401).json({ error: "Token do agente inválido" });
  } catch (error) {
    errorFilter(error, res);
  }
}

export class RadioController {
  routerPublic = Router();
  routerPrivate = Router();
  routerAgent = Router();

  constructor() {
    this.routerPublic.get("/now", this.now.bind(this));
    this.routerPublic.get("/stream", this.stream.bind(this));

    this.routerAgent.use(onlyAgent);
    this.routerAgent.post("/plan", this.plan.bind(this));
    this.routerAgent.post("/tracks", AUDIO_BODY, this.createFromAgent.bind(this));

    this.routerPrivate.use(AuthPolice);
    this.routerPrivate.get("/sync", this.sync.bind(this));
    this.routerPrivate.put("/sync/rules", this.setRules.bind(this));
    this.routerPrivate.put("/sync/missing", this.resolveMissing.bind(this));
    this.routerPrivate.put("/sync/removed", this.restore.bind(this));
    this.routerPrivate.post("/sync/token", this.createToken.bind(this));
    this.routerPrivate.delete("/sync/token", this.revokeToken.bind(this));
    this.routerPrivate.get("/announcer", this.clips.bind(this));
    this.routerPrivate.post("/announcer/create", this.createClip.bind(this));
    this.routerPrivate.put("/announcer/:id/update", this.updateClip.bind(this));
    this.routerPrivate.put("/announcer/:id/audio/:voice", AUDIO_BODY, this.setClipAudio.bind(this));
    this.routerPrivate.get("/announcer/:id/audio/:voice", this.clipAudio.bind(this));
    this.routerPrivate.delete("/announcer/:id/delete", this.deleteClip.bind(this));
    this.routerPrivate.get("/", this.findAll.bind(this));
    this.routerPrivate.put("/on-air", this.setOnAir.bind(this));
    this.routerPrivate.post("/tracks/create", AUDIO_BODY, this.create.bind(this));
    this.routerPrivate.get("/tracks/:id/audio", this.audio.bind(this));
    this.routerPrivate.put("/tracks/:id/update", this.update.bind(this));
    this.routerPrivate.delete("/tracks/:id/delete", this.delete.bind(this));
  }

  async now(_req: Request, res: Response) {
    try {
      res.set("Cache-Control", "no-store").status(200).json(await radioService.now());
    } catch (error) {
      errorFilter(error, res);
    }
  }

  /** Resposta sem fim: o mesmo áudio, no mesmo instante, para todos os ouvintes. */
  async stream(req: Request, res: Response) {
    try {
      const open = () => {
        if (res.headersSent) return;
        // X-Accel-Buffering: o nginx da frente não pode juntar a transmissão antes de entregar.
        res.writeHead(200, { "Content-Type": "audio/mpeg", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
      };
      const leave = await radioService.tuneIn(
        {
          // Sem `lang`, é o site antigo: segue em português.
          voice: req.query.lang === "en" ? "en" : "pt",
          write: (chunk) => {
            open();
            res.write(chunk);
          },
          end: () => {
            if (!res.headersSent) res.status(503);
            res.end();
          },
          pending: () => res.writableLength,
        },
        clientIp(req),
      );
      res.on("close", leave);
      if (res.destroyed) leave();
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async sync(_req: Request, res: Response) {
    try {
      res.status(200).json(await radioService.sync());
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async setRules(req: Request, res: Response) {
    try {
      await radioService.setRules(req.body);
      res.status(200).json({ message: "Escolhas salvas" });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async resolveMissing(req: Request, res: Response) {
    try {
      await radioService.resolveMissing(req.body);
      res.status(200).json({ message: "Pendências resolvidas" });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async restore(req: Request, res: Response) {
    try {
      await radioService.restore(req.body);
      res.status(200).json({ message: "Liberadas para envio" });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async createToken(_req: Request, res: Response) {
    try {
      res.set("Cache-Control", "no-store").status(201).json({ token: await radioService.createAgentToken() });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async revokeToken(_req: Request, res: Response) {
    try {
      await radioService.revokeAgentToken();
      res.status(200).json({ message: "Token revogado" });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async plan(req: Request, res: Response) {
    try {
      res.status(200).json(await radioService.plan(req.body));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async createFromAgent(req: Request, res: Response) {
    try {
      res.status(201).json(await radioService.addFromAgent(req.query, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async clips(_req: Request, res: Response) {
    try {
      res.status(200).json(await announcerService.list());
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async createClip(req: Request, res: Response) {
    try {
      res.status(201).json(await announcerService.create(req.body));
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async updateClip(req: Request, res: Response) {
    try {
      await announcerService.update(req.params.id || "", req.body);
      res.status(200).json({ message: "Fala atualizada" });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async setClipAudio(req: Request, res: Response) {
    try {
      await announcerService.setAudio(req.params.id || "", req.params.voice, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
      res.status(200).json({ message: "Áudio salvo" });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async clipAudio(req: Request, res: Response) {
    try {
      const audio = await announcerService.audio(req.params.id || "", req.params.voice);
      res.status(200).type("audio/mpeg").end(audio);
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async deleteClip(req: Request, res: Response) {
    try {
      await announcerService.remove(req.params.id || "");
      res.status(200).json({ message: "Fala excluída" });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async findAll(_req: Request, res: Response) {
    try {
      res.status(200).json(await radioService.list());
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async setOnAir(req: Request, res: Response) {
    try {
      await radioService.setOnAir(req.body);
      res.status(200).json({ message: "Rádio atualizada" });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async create(req: Request, res: Response) {
    try {
      const track = await radioService.add(req.query, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
      res.status(201).json({ message: "Música adicionada", track });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async audio(req: Request, res: Response) {
    try {
      const audio = await radioService.audio(req.params.id || "");
      res.status(200).type("audio/mpeg").end(audio);
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async update(req: Request, res: Response) {
    try {
      await radioService.update(req.params.id || "", req.body);
      res.status(200).json({ message: "Música atualizada" });
    } catch (error) {
      errorFilter(error, res);
    }
  }

  async delete(req: Request, res: Response) {
    try {
      await radioService.remove(req.params.id || "");
      res.status(200).json({ message: "Música removida" });
    } catch (error) {
      errorFilter(error, res);
    }
  }
}
