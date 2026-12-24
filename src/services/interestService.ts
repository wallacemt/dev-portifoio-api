import type { interest, Prisma } from "@prisma/client";
import { getUiTexts } from "../i18n";
import { prisma } from "../prisma/prismaClient";
import { applyTranslations } from "../translation/applyTranslations";
import { enqueueTranslation, removeTranslations } from "../translation/enqueueTranslation";
import { Exception } from "../utils/exception";
import { type InterestInput, interestReorderSchema, interestSchema } from "../validations/interestValidation";

const OBJECT_ID = /^[a-f\d]{24}$/i;
const MAX_NOW = 6;
const byOrder: Prisma.interestOrderByWithRelationInput[] = [{ order: "asc" }, { updatedAt: "desc" }];

function toPublic({ id, category, title, byline, note, status, url, embedUrl }: interest) {
  return { id, category, title, byline, note, status, url, embedUrl };
}

export class InterestService {
  async findPublic(ownerId: string, language?: string) {
    if (!OBJECT_ID.test(ownerId)) throw new Exception("ID de owner inválido", 400);
    const [rows, owner] = await Promise.all([
      prisma.interest.findMany({ where: { ownerId, active: true }, orderBy: byOrder }),
      prisma.owner.findUnique({ where: { id: ownerId }, select: { id: true, manifesto: true } }),
    ]);
    const [interests, owners] = await Promise.all([
      applyTranslations("interest", rows, language),
      applyTranslations("owner", owner ? [owner] : [], language),
    ]);
    const now = interests.filter(({ status }) => status === "now").slice(0, MAX_NOW);
    const favorites = interests.filter(({ status }) => status === "favorite");
    const shown = new Set([...now, ...favorites]);
    return {
      now: now.map(toPublic),
      favorites: favorites.map(toPublic),
      // Sem status ou concluído também conta quem a pessoa é.
      others: interests.filter((row) => !shown.has(row)).map(toPublic),
      manifesto: owners[0]?.manifesto ?? null,
      texts: getUiTexts("interests", language),
    };
  }

  findAll(ownerId: string) {
    return prisma.interest.findMany({ where: { ownerId }, orderBy: [{ category: "asc" }, ...byOrder] });
  }

  async create(ownerId: string, body: unknown): Promise<interest> {
    const data = this.validate(body);
    const order = await this.nextOrder(ownerId, data.category);
    const created = await prisma.interest.create({ data: { ...data, order, ownerId } });
    await enqueueTranslation("interest", created.id, created);
    return created;
  }

  async update(id: string, ownerId: string, patch: object): Promise<interest> {
    const existing = await this.findOwned(id, ownerId);
    const { id: _id, ownerId: _owner, order, createdAt: _created, updatedAt: _updated, ...current } = existing;
    const data = this.validate({ ...current, ...patch });
    const moved = data.category !== existing.category;
    const updated = await prisma.interest.update({
      where: { id },
      data: { ...data, order: moved ? await this.nextOrder(ownerId, data.category) : order },
    });
    await enqueueTranslation("interest", id, updated);
    return updated;
  }

  /** `ids` precisa ter exatamente os itens da categoria: ordem parcial é erro. */
  async reorder(ownerId: string, body: unknown): Promise<void> {
    const parsed = interestReorderSchema.safeParse(body);
    if (!parsed.success) throw new Exception("Ordem inválida", 400);
    const { category, ids } = parsed.data;
    const rows = await prisma.interest.findMany({ where: { ownerId, category }, select: { id: true } });
    const known = new Set(rows.map(({ id }) => id));
    const matches = ids.length === known.size && new Set(ids).size === ids.length && ids.every((id) => known.has(id));
    if (!matches) throw new Exception("A ordem deve conter exatamente os itens da categoria", 400);
    await prisma.$transaction(ids.map((id, order) => prisma.interest.update({ where: { id }, data: { order } })));
  }

  async delete(id: string, ownerId: string): Promise<void> {
    await this.findOwned(id, ownerId);
    await prisma.interest.delete({ where: { id } });
    await removeTranslations("interest", id);
  }

  private async nextOrder(ownerId: string, category: string): Promise<number> {
    const last = await prisma.interest.findFirst({ where: { ownerId, category }, orderBy: { order: "desc" }, select: { order: true } });
    return last ? last.order + 1 : 0;
  }

  private async findOwned(id: string, ownerId: string): Promise<interest> {
    const row = OBJECT_ID.test(id) ? await prisma.interest.findFirst({ where: { id, ownerId } }) : null;
    if (!row) throw new Exception("Interesse não encontrado", 404);
    return row;
  }

  private validate(body: unknown): InterestInput {
    const parsed = interestSchema.safeParse(body);
    if (parsed.success) return parsed.data;
    const [issue] = parsed.error.issues;
    throw new Exception(issue?.message ?? "Dados inválidos", 400, { field: String(issue?.path[0] ?? ""), code: "invalid" });
  }
}
