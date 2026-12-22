import { createHash, randomBytes } from "node:crypto";
import type { mcpToken } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../prisma/prismaClient";
import { devDebugger } from "../utils/devDebugger";
import { Exception } from "../utils/exception";

const PREFIX = "pmcp_";
const DAY_MS = 86_400_000;
const MAX_TOKENS = 20;
const OBJECT_ID = /^[a-f\d]{24}$/i;

export type McpScope = "read" | "write";
export interface McpIdentity {
  ownerId: string;
  scope: McpScope;
  /** Contatos são dados pessoais: só com permissão explícita no token. */
  leads: boolean;
}

const createSchema = z
  .object({
    name: z.string({ required_error: "Dê um nome ao token" }).trim().min(1, "Dê um nome ao token").max(60),
    scope: z.enum(["read", "write"]),
    leads: z.boolean().default(false),
    expiresInDays: z.number().int().min(1).max(365).nullish(),
  })
  .strict();

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function toView({ tokenHash: _hash, ownerId: _owner, ...token }: mcpToken) {
  return token;
}

export class McpTokenService {
  async list(ownerId: string) {
    return (await prisma.mcpToken.findMany({ where: { ownerId }, orderBy: { createdAt: "desc" } })).map(toView);
  }

  /** Única vez em que o valor do token existe fora do cliente. */
  async create(ownerId: string, body: unknown) {
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) throw new Exception(parsed.error.issues[0]?.message ?? "Dados inválidos", 400);
    if ((await prisma.mcpToken.count({ where: { ownerId } })) >= MAX_TOKENS) {
      throw new Exception(`Limite de ${MAX_TOKENS} tokens atingido; revogue um antes de criar outro`, 409);
    }
    const { name, scope, leads, expiresInDays } = parsed.data;
    const token = PREFIX + randomBytes(32).toString("base64url");
    const created = await prisma.mcpToken.create({
      data: {
        name,
        scope,
        leads,
        prefix: token.slice(0, PREFIX.length + 4),
        tokenHash: hashToken(token),
        expiresAt: expiresInDays ? new Date(Date.now() + expiresInDays * DAY_MS) : null,
        ownerId,
      },
    });
    return { ...toView(created), token };
  }

  async revoke(id: string, ownerId: string): Promise<void> {
    const { count } = OBJECT_ID.test(id) ? await prisma.mcpToken.deleteMany({ where: { id, ownerId } }) : { count: 0 };
    if (count === 0) throw new Exception("Token não encontrado", 404);
  }

  async authenticate(authorization: string | undefined): Promise<McpIdentity | null> {
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token.startsWith(PREFIX)) return null;
    const row = await prisma.mcpToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!row || (row.expiresAt && row.expiresAt <= new Date())) return null;
    // Informativo: não atrasa nem derruba a chamada.
    prisma.mcpToken
      .updateMany({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
      .catch((error) => devDebugger("Falha ao registrar uso do token MCP", error, "warn"));
    return { ownerId: row.ownerId, scope: row.scope === "write" ? "write" : "read", leads: row.leads === true };
  }
}
