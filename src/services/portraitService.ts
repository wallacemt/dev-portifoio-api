import type { portrait } from "@prisma/client";
import { prisma } from "../prisma/prismaClient";
import { applyTranslations } from "../translation/applyTranslations";
import { enqueueTranslation, removeTranslations } from "../translation/enqueueTranslation";
import { croppedCloudinary } from "../utils/cloudinaryTransform";
import { Exception } from "../utils/exception";
import { type PortraitInput, portraitFields, portraitReorderSchema } from "../validations/portraitValidation";
import { defaultPortraits } from "./portraitDefaults";

const OBJECT_ID = /^[a-f\d]{24}$/i;
/** As fotos passam sozinhas: com mais que isso, ninguém vê as últimas. */
export const MAX_PORTRAITS = 16;

/** Fotos da seção "metade código, metade música". Sempre sobra ao menos uma. */
export class PortraitService {
  async findPublic(ownerId: string, language?: string) {
    if (!OBJECT_ID.test(ownerId)) throw new Exception("ID de owner inválido", 400);
    const [rows, name] = await Promise.all([this.rows(ownerId), this.ownerName(ownerId)]);
    if (rows.length === 0) return defaultPortraits(name, language).map(({ id, url, alt }) => ({ id, url, alt }));

    // Descrição de fábrica intocada já tem tradução pronta no catálogo.
    const original = new Map(defaultPortraits(name).map(({ id, alt }) => [id, alt]));
    const local = new Map(defaultPortraits(name, language).map(({ id, alt }) => [id, alt]));
    const translated = await applyTranslations("portrait", rows, language);
    return rows.map(({ id, url, crop, alt }, index) => ({
      id,
      url: croppedCloudinary(url, crop),
      alt: (original.get(id) === alt ? local.get(id) : translated[index]?.alt) ?? alt,
    }));
  }

  async findAll(ownerId: string) {
    const rows = await this.rows(ownerId);
    const list = rows.length > 0 ? rows : defaultPortraits(await this.ownerName(ownerId));
    return list.map(({ id, url, crop, alt }) => ({ id, url, crop, alt, preview: croppedCloudinary(url, crop) }));
  }

  async create(ownerId: string, body: unknown): Promise<portrait> {
    const data = this.validate(body);
    const rows = await this.stored(ownerId);
    if (rows.length >= MAX_PORTRAITS) throw new Exception(`São no máximo ${MAX_PORTRAITS} fotos. Remova uma antes de adicionar outra`, 400);
    const order = Math.max(...rows.map((row) => row.order)) + 1;
    const created = await prisma.portrait.create({ data: { ...data, order, ownerId } });
    await enqueueTranslation("portrait", created.id, created);
    return created;
  }

  async update(id: string, ownerId: string, patch: object): Promise<portrait> {
    const { url, crop, alt } = await this.findOwned(id, ownerId);
    const data = this.validate({ url, crop, alt, ...patch });
    // Foto trocada sem recorte novo: o antigo é de outra imagem.
    if (data.url !== url && !("crop" in patch)) data.crop = null;
    const updated = await prisma.portrait.update({ where: { id }, data: { ...data, crop: data.crop ?? { unset: true } } });
    if (data.alt !== alt) await enqueueTranslation("portrait", id, updated);
    return updated;
  }

  /** `ids` precisa ter exatamente as fotos que existem: ordem parcial é erro. */
  async reorder(ownerId: string, body: unknown): Promise<void> {
    const parsed = portraitReorderSchema.safeParse(body);
    if (!parsed.success) throw new Exception("Ordem inválida", 400);
    const { ids } = parsed.data;
    const known = new Set((await this.stored(ownerId)).map(({ id }) => id));
    const matches = ids.length === known.size && new Set(ids).size === ids.length && ids.every((id) => known.has(id));
    if (!matches) throw new Exception("A ordem deve conter exatamente as fotos que existem", 400);
    await prisma.$transaction(ids.map((id, order) => prisma.portrait.update({ where: { id }, data: { order } })));
  }

  async delete(id: string, ownerId: string): Promise<void> {
    await this.findOwned(id, ownerId);
    if ((await prisma.portrait.count({ where: { ownerId } })) <= 1) {
      throw new Exception("A seção precisa de ao menos uma foto. Adicione outra antes de remover esta", 409);
    }
    await prisma.portrait.delete({ where: { id } });
    await removeTranslations("portrait", id);
  }

  private rows(ownerId: string): Promise<portrait[]> {
    return prisma.portrait.findMany({ where: { ownerId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  }

  private async ownerName(ownerId: string): Promise<string> {
    const owner = await prisma.owner.findUnique({ where: { id: ownerId }, select: { name: true } });
    return owner?.name ?? "";
  }

  /** Na primeira alteração, as fotos de fábrica viram registros como os outros. */
  private async stored(ownerId: string): Promise<portrait[]> {
    const rows = await this.rows(ownerId);
    if (rows.length > 0) return rows;
    const defaults = defaultPortraits(await this.ownerName(ownerId));
    await prisma.portrait.createMany({ data: defaults.map(({ crop: _none, ...photo }) => ({ ...photo, ownerId })) });
    return await this.rows(ownerId);
  }

  private async findOwned(id: string, ownerId: string): Promise<portrait> {
    const row = (await this.stored(ownerId)).find((photo) => photo.id === id);
    if (!row) throw new Exception("Foto não encontrada", 404);
    return row;
  }

  private validate(body: unknown): PortraitInput {
    const parsed = portraitFields.safeParse(body);
    if (parsed.success) return parsed.data;
    const [issue] = parsed.error.issues;
    throw new Exception(issue?.message ?? "Dados inválidos", 400, { field: String(issue?.path[0] ?? ""), code: "invalid" });
  }
}
