import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { type Request, type Response, Router } from "express";
import { createMcpServer } from "../mcp/server";
import { McpTokenService } from "../services/mcpTokenService";
import { devDebugger } from "../utils/devDebugger";

const rpcError = (code: number, message: string) => ({ jsonrpc: "2.0", error: { code, message }, id: null });

/**
 * Servidor MCP (Streamable HTTP, stateless): cada POST cria um servidor com as
 * ferramentas permitidas ao token e o descarta. Sem sessão para guardar ou
 * expirar, então GET (stream) e DELETE (encerrar sessão) não se aplicam.
 */
export class McpController {
  router = Router();
  private tokenService = new McpTokenService();

  constructor() {
    this.router.post("/", this.handle.bind(this));
    this.router.all("/", (_req, res) => {
      res.status(405).setHeader("Allow", "POST").json(rpcError(-32_000, "Method not allowed"));
    });
  }

  async handle(req: Request, res: Response) {
    try {
      const identity = await this.tokenService.authenticate(req.headers.authorization);
      if (!identity) {
        res.status(401).setHeader("WWW-Authenticate", "Bearer").json(rpcError(-32_001, "Token inválido, expirado ou revogado"));
        return;
      }
      const server = createMcpServer(identity);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => {
        server.close().catch((error) => devDebugger("Falha ao encerrar servidor MCP", error, "warn"));
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      devDebugger("Erro no servidor MCP", error, "error");
      if (!res.headersSent) res.status(500).json(rpcError(-32_603, "Internal server error"));
    }
  }
}
