import type { JsonValue } from "@prisma/client/runtime/library";
import { version } from "../../package.json";
import { env } from "../env";
import { prisma } from "../prisma/prismaClient";

export const serverStatus = () => ({
  status: "healthy",
  versao: version,
  ambiente: env.NODE_ENV || "development",
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  versao_node: process.version,
  plataforma: process.platform,
  regiao: "oregon-us-west",
});

export class StatusService {
  async getStatus() {
    const database: {
      status: string;
      latencia: string;
      conexoes?: JsonValue;
      versao?: JsonValue;
      erro?: string;
    } = {
      status: "",
      latencia: "",
    };

    try {
      const start = Date.now();
      await prisma.$runCommandRaw({ ping: 1 });
      const latency = Date.now() - start;

      const stats = await prisma.$runCommandRaw({ serverStatus: 1 });
      database.status = "healthy";
      database.latencia = `${latency}ms`;
      database.conexoes = stats.connections;
      database.versao = stats.version;
    } catch (err: unknown) {
      database.status = "unhealthy";
      database.erro = (err as Error).message;
    }

    return {
      updatedAt: new Date().toISOString(),
      database,
      server: serverStatus(),
    };
  }
}
