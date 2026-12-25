import type { lead, Prisma } from "@prisma/client";
import { prisma } from "../prisma/prismaClient";
import { leadCrypto } from "../utils/leadCrypto";

/** Dados pessoais e texto livre: nunca saem deste arquivo cifrados nem entram no banco em claro. */
export const ENCRYPTED_FIELDS = [
  "name",
  "email",
  "phone",
  "company",
  "serviceOther",
  "description",
  "jobUrl",
  "message",
  "techsOther",
  "integrationsOther",
  "materialsUrl",
  "notes",
  "referrerOrigin",
] as const satisfies readonly (keyof lead)[];

export const UNREADABLE = "[indecifrável]";

export function encryptLeadFields<T extends object>(data: T): T {
  const result = { ...data } as Record<string, unknown>;
  for (const field of ENCRYPTED_FIELDS) {
    const value = result[field];
    if (typeof value === "string") result[field] = value ? leadCrypto().encrypt(field, value) : undefined;
  }
  return result as T;
}

function decryptLead(row: lead) {
  const { emailHash: _emailHash, enrichTokenHash: _hash, notifyClaimedAt: _claimed, ...visible } = row;
  const result = visible as Record<string, unknown>;
  for (const field of ENCRYPTED_FIELDS) {
    const value = row[field];
    if (!value) continue;
    try {
      result[field] = leadCrypto().decrypt(field, value);
    } catch {
      // Chave perdida ou rotacionada: um lead ilegível não derruba a lista.
      result[field] = UNREADABLE;
    }
  }
  return result as typeof visible;
}

export type DecryptedLead = ReturnType<typeof decryptLead>;

export class LeadRepository {
  async create(data: Omit<Prisma.leadUncheckedCreateInput, "emailHash"> & { email: string }): Promise<string> {
    const created = await prisma.lead.create({
      data: { ...encryptLeadFields(data), emailHash: leadCrypto().hmac(data.email) },
      select: { id: true },
    });
    return created.id;
  }

  /** Uso único e atômico: o hash some na mesma escrita que grava os campos. */
  async enrichByToken(tokenHash: string, build: (language: string) => Promise<Prisma.leadUpdateManyMutationInput>) {
    const target = await prisma.lead.findFirst({
      where: { enrichTokenHash: tokenHash, enrichTokenExpiresAt: { gt: new Date() } },
      select: { id: true, language: true },
    });
    if (!target) return false;
    const { count } = await prisma.lead.updateMany({
      where: { id: target.id, enrichTokenHash: tokenHash },
      data: { ...encryptLeadFields(await build(target.language)), enrichTokenHash: null, enrichedAt: new Date() },
    });
    return count === 1;
  }

  async findMany(where: Prisma.leadWhereInput, skip?: number, take?: number): Promise<DecryptedLead[]> {
    const rows = await prisma.lead.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take });
    return rows.map(decryptLead);
  }

  count(where: Prisma.leadWhereInput) {
    return prisma.lead.count({ where });
  }

  async findById(id: string, ownerId: string): Promise<DecryptedLead | null> {
    const row = await prisma.lead.findFirst({ where: { id, ownerId } });
    return row ? decryptLead(row) : null;
  }

  /** Sem dono na busca: só para o envio de avisos, que não responde a ninguém. */
  async findForNotification(id: string): Promise<DecryptedLead | null> {
    const row = await prisma.lead.findUnique({ where: { id } });
    return row ? decryptLead(row) : null;
  }

  async update(id: string, ownerId: string, data: Prisma.leadUpdateManyMutationInput): Promise<boolean> {
    return (await prisma.lead.updateMany({ where: { id, ownerId }, data })).count === 1;
  }

  async delete(id: string, ownerId: string): Promise<boolean> {
    return (await prisma.lead.deleteMany({ where: { id, ownerId } })).count === 1;
  }

  async deleteByEmail(email: string, ownerId: string): Promise<number> {
    return (await prisma.lead.deleteMany({ where: { emailHash: leadCrypto().hmac(email), ownerId } })).count;
  }

  async purgeExpired(now: Date): Promise<number> {
    return (await prisma.lead.deleteMany({ where: { purgeAfter: { lt: now } } })).count;
  }
}
