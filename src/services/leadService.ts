import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { env } from "../env";
import { isEmailConfigured } from "../notifications/resendClient";
import { notifyLead, scheduleLeadNotification } from "../notifications/leadNotifier";
import { prisma } from "../prisma/prismaClient";
import { type DecryptedLead, LeadRepository } from "../repository/leadRepository";
import { Exception } from "../utils/exception";
import { leadCrypto } from "../utils/leadCrypto";
import { assertLeadRateLimit } from "../utils/leadRateLimit";
import { TURNSTILE_ACTIONS, verifyTurnstile } from "../utils/turnstile";
import {
  type LeadBatchStatusInput,
  type LeadCreateInput,
  type LeadListFilters,
  type LeadStatusInput,
  leadCreateSchema,
  leadEnrichSchema,
  leadIdSchema,
  leadValidationError,
} from "../validations/leadValidation";
import { listPagination } from "../validations/ownerListValidation";
import { PricingService } from "./pricingService";

const DAY_MS = 86_400_000;
const MIN_ELAPSED_MS = 3000;
const RETAIN_DAYS = 365;
// ponytail: busca textual decifra em memória (ADR-19); acima disso, repensar o índice.
const MAX_SEARCH_LEADS = 2000;

const isObjectId = (id: string) => leadIdSchema.safeParse(id).success;
/** As mesmas chaves que `leadNotifier.ts` olha antes de agradecer. */
const thanksEnabled = () => isEmailConfigured() && env.LEAD_CONFIRMATION_ENABLED;
const newToken = () => randomBytes(32).toString("base64url");
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function originOf(referrer: string | undefined): string | undefined {
  try {
    const { origin } = new URL(referrer ?? "");
    return origin === "null" ? undefined : origin;
  } catch {
    return;
  }
}

function isBot(body: unknown): boolean {
  const { website, elapsedMs } = (body ?? {}) as { website?: unknown; elapsedMs?: unknown };
  return Boolean(website) || (typeof elapsedMs === "number" && elapsedMs < MIN_ELAPSED_MS);
}

function toSummary(lead: DecryptedLead) {
  const { id, kind, name, company, serviceTitle, language, status, spamCheck, notifyStatus, createdAt, enrichedAt } = lead;
  const subject = serviceTitle || lead.serviceOther || (kind === "recruiter" ? "Recrutamento" : "Projeto");
  const message = (kind === "recruiter" ? lead.message : lead.description) ?? "";
  const snippet = Array.from(message.replace(/\s+/g, " ").trim()).slice(0, 140).join("");
  return { id, kind, name, company, serviceTitle, subject, snippet, language, status, spamCheck, notifyStatus, createdAt, enrichedAt };
}

function statusChange({ status, archivedReason }: LeadStatusInput): Prisma.leadUpdateManyMutationInput {
  const now = new Date();
  return {
    status,
    archivedReason: status === "archived" ? (archivedReason ?? "other") : null,
    ...(status === "new" && { seenAt: null }),
    ...(status === "seen" && { seenAt: now }),
    ...(status === "replied" && { repliedAt: now }),
    archivedAt: status === "archived" ? now : null,
  };
}

export class LeadService {
  private repository = new LeadRepository();
  private pricing = new PricingService();

  /** A ordem das camadas é a da ADR-04: o bot recebe um 201 idêntico ao real e não aprende nada. */
  async create(body: unknown, ip: string): Promise<{ enrichToken: string; confirmation: boolean }> {
    const crypto = leadCrypto();
    if (isBot(body)) return { enrichToken: newToken(), confirmation: thanksEnabled() };
    await assertLeadRateLimit("ip", crypto.hmac(ip));

    const parsed = leadCreateSchema.safeParse(body);
    if (!parsed.success) throw leadValidationError(parsed.error);
    const input = parsed.data;

    const captcha = await verifyTurnstile(input.turnstileToken, ip, TURNSTILE_ACTIONS.lead);
    if (captcha === "invalid") throw new Exception("captcha", 403, { code: "invalid" });
    // Depois da verificação: uma recusa não gasta os envios de quem escreveu.
    await assertLeadRateLimit("email", crypto.hmac(input.email));

    const owner = await prisma.owner.findFirst({ select: { id: true } });
    if (!owner) throw new Exception("unavailable", 503);

    const enrichToken = newToken();
    const now = Date.now();
    const id = await this.repository.create({
      kind: input.kind,
      name: input.name,
      email: input.email,
      company: input.company,
      ...(await this.kindFields(input)),
      language: input.language,
      sourcePath: input.sourcePath,
      referrerOrigin: originOf(input.referrer),
      utmSource: input.utmSource,
      utmMedium: input.utmMedium,
      utmCampaign: input.utmCampaign,
      privacyNoticeVersion: input.privacyNoticeVersion,
      spamCheck: captcha === "ok" ? "passed" : "unverified",
      enrichTokenHash: hashToken(enrichToken),
      enrichTokenExpiresAt: new Date(now + DAY_MS),
      purgeAfter: new Date(now + env.LEAD_RETENTION_DAYS * DAY_MS),
      ownerId: owner.id,
    });
    scheduleLeadNotification(id);
    // O agradecimento só sai para quem passou na verificação; o site não promete o que não vai chegar.
    return { enrichToken, confirmation: captcha === "ok" && thanksEnabled() };
  }

  private async kindFields(input: LeadCreateInput) {
    if (input.kind === "recruiter") return { jobUrl: input.jobUrl, message: input.message };
    const isCatalog = input.service !== "other" && input.service !== "unknown";
    const service = isCatalog
      ? await prisma.service.findUnique({ where: { sId: input.service }, select: { id: true, title: true } })
      : null;
    if (isCatalog && !service) {
      throw new Exception("validation_failed", 400, { fields: [{ field: "service", code: "invalid" }] });
    }
    return {
      serviceId: service?.id,
      serviceTitle: service?.title,
      serviceOther: input.serviceOther,
      serviceIdPrefilled: input.serviceIdPrefilled,
      description: input.description,
      phone: input.phone,
      preferredChannel: input.preferredChannel,
    };
  }

  async enrich(body: unknown, ip: string): Promise<void> {
    await assertLeadRateLimit("enrich", leadCrypto().hmac(ip));
    const parsed = leadEnrichSchema.safeParse(body);
    if (!parsed.success) throw leadValidationError(parsed.error);
    const { token, ...fields } = parsed.data;

    const saved = await this.repository.enrichByToken(hashToken(token), async (language) => {
      const { currency, ranges } = await this.pricing.getBudgetRanges(language);
      const range = ranges.find(({ key }) => key === fields.budgetRange);
      return {
        ...fields,
        enrichNotifyPending: true,
        ...(fields.budgetRange && { currency }),
        // Snapshot: a faixa muda a cada revisão; o lead guarda a que o visitante viu.
        ...(range && { budgetSnapshot: { currency, min: range.min, max: range.max } }),
      };
    });
    if (!saved) throw new Exception("token.invalid", 404);
  }

  getBudgetRanges(language?: string) {
    return this.pricing.getBudgetRanges(language);
  }

  async list(ownerId: string, filters: LeadListFilters) {
    const { page, limit } = listPagination(filters);
    const where: Prisma.leadWhereInput = {
      ownerId,
      status: filters.status,
      kind: filters.kind,
      serviceId: filters.service,
      language: filters.leadLanguage,
      ...(filters.enriched !== undefined && { enrichedAt: { isSet: filters.enriched } }),
    };
    const skip = (page - 1) * limit;
    if (!filters.search) {
      const [leads, total] = await Promise.all([this.repository.findMany(where, skip, limit), this.repository.count(where)]);
      return { leads: leads.map(toSummary), meta: { page, limit, total, hasNextPage: skip + leads.length < total } };
    }
    const term = filters.search.toLowerCase();
    const matches = (await this.repository.findMany(where, 0, MAX_SEARCH_LEADS)).filter((lead) =>
      [lead.name, lead.company, lead.email].some((value) => value?.toLowerCase().includes(term))
    );
    return {
      leads: matches.slice(skip, skip + limit).map(toSummary),
      meta: { page, limit, total: matches.length, hasNextPage: skip + limit < matches.length },
    };
  }

  async stats(ownerId: string) {
    const weekAgo = new Date(Date.now() - 7 * DAY_MS);
    const count = (where: Prisma.leadWhereInput) => this.repository.count({ ownerId, ...where });
    const [fresh, seen, replied, archived, notifyFailed, unverified, spamLast7d] = await Promise.all([
      count({ status: "new" }),
      count({ status: "seen" }),
      count({ status: "replied" }),
      count({ status: "archived" }),
      count({ notifyStatus: "failed" }),
      count({ spamCheck: "unverified" }),
      count({ archivedReason: "spam", createdAt: { gte: weekAgo } }),
    ]);
    return { new: fresh, seen, replied, archived, notifyFailed, unverified, spamLast7d };
  }

  async findById(id: string, ownerId: string): Promise<DecryptedLead> {
    const lead = isObjectId(id) ? await this.repository.findById(id, ownerId) : null;
    if (!lead) throw new Exception("Lead não encontrado", 404);
    return lead;
  }

  async updateStatus(id: string, ownerId: string, input: LeadStatusInput) {
    return await this.change(id, ownerId, statusChange(input));
  }

  async updateBatchStatus(ownerId: string, { ids, ...input }: LeadBatchStatusInput) {
    const data = statusChange(input);
    const results = await Promise.all(
      ids.map(async (id) => {
        try {
          if (isObjectId(id) && (await this.repository.update(id, ownerId, data))) {
            return { id, ok: true as const };
          }
          return { id, ok: false as const, status: 404, error: "Lead não encontrado" };
        } catch {
          return { id, ok: false as const, status: 500, error: "Erro ao atualizar o lead" };
        }
      })
    );
    return { results };
  }

  /** Registro explícito de nova finalidade (contrato), por mais 12 meses (ADR-09). */
  async retain(id: string, ownerId: string) {
    const until = new Date(Date.now() + RETAIN_DAYS * DAY_MS);
    return await this.change(id, ownerId, { retainedUntil: until, purgeAfter: until });
  }

  /** Novo ciclo de tentativas, na hora. O que já saiu não sai de novo. */
  async resendNotification(id: string, ownerId: string) {
    if (!isEmailConfigured()) throw new Exception("Envio de e-mail não configurado", 503);
    const lead = await this.findById(id, ownerId);
    if (lead.notifyStatus === "sent") throw new Exception("O aviso deste contato já foi enviado", 409);
    await this.repository.update(id, ownerId, { notifyStatus: "pending", notifyAttempts: 0, notifyNextAt: new Date() });
    await notifyLead(id);
    return await this.findById(id, ownerId);
  }

  private async change(id: string, ownerId: string, data: Prisma.leadUpdateManyMutationInput) {
    if (!(isObjectId(id) && (await this.repository.update(id, ownerId, data)))) {
      throw new Exception("Lead não encontrado", 404);
    }
    return await this.findById(id, ownerId);
  }

  async delete(id: string, ownerId: string): Promise<void> {
    if (!(isObjectId(id) && (await this.repository.delete(id, ownerId)))) throw new Exception("Lead não encontrado", 404);
  }

  async deleteByEmail(email: unknown, ownerId: string): Promise<number> {
    if (typeof email !== "string" || !email.includes("@")) throw new Exception("Informe um e-mail válido", 400);
    return await this.repository.deleteByEmail(email, ownerId);
  }

  /** Expurgo LGPD, chamado diariamente pelo worker. */
  purgeExpired(now = new Date()): Promise<number> {
    return this.repository.purgeExpired(now);
  }
}
