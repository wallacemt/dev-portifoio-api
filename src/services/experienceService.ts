import type { experience } from "@prisma/client";
import { getUiTexts } from "../i18n";
import { prisma } from "../prisma/prismaClient";
import { applyTranslations } from "../translation/applyTranslations";
import { enqueueTranslation, removeTranslations } from "../translation/enqueueTranslation";
import { Exception } from "../utils/exception";
import { fromMonth, toMonth } from "../utils/timelineRules";
import { type ExperienceInput, experienceSchema } from "../validations/experienceValidation";

const OBJECT_ID = /^[a-f\d]{24}$/i;

export function toExperienceView(row: experience) {
  return { ...row, start: toMonth(row.start), end: row.end ? toMonth(row.end) : null };
}

const toRow = (input: ExperienceInput) => ({
  ...input,
  start: fromMonth(input.start),
  end: input.end ? fromMonth(input.end) : null,
});

export class ExperienceService {
  async findPublic(ownerId: string, language?: string) {
    if (!OBJECT_ID.test(ownerId)) throw new Exception("ID de owner inválido", 400);
    const rows = await prisma.experience.findMany({ where: { ownerId, active: true }, orderBy: { start: "desc" } });
    const translated = await applyTranslations("experience", rows, language);
    return { experiences: translated.map(toExperienceView), texts: getUiTexts("experience", language) };
  }

  async findAll(ownerId: string) {
    const rows = await prisma.experience.findMany({ where: { ownerId }, orderBy: { start: "desc" } });
    return rows.map(toExperienceView);
  }

  async create(ownerId: string, body: unknown) {
    const data = await this.validate(ownerId, body);
    const created = await prisma.experience.create({ data: { ...toRow(data), ownerId } });
    await enqueueTranslation("experience", created.id, created);
    return toExperienceView(created);
  }

  async update(id: string, ownerId: string, patch: object) {
    const { id: _id, ownerId: _owner, createdAt: _created, updatedAt: _updated, ...current } = toExperienceView(
      await this.findOwned(id, ownerId)
    );
    const data = await this.validate(ownerId, { ...current, ...patch });
    const updated = await prisma.experience.update({ where: { id }, data: toRow(data) });
    await enqueueTranslation("experience", id, updated);
    return toExperienceView(updated);
  }

  async delete(id: string, ownerId: string): Promise<void> {
    await this.findOwned(id, ownerId);
    await prisma.experience.delete({ where: { id } });
    await removeTranslations("experience", id);
  }

  private async findOwned(id: string, ownerId: string): Promise<experience> {
    const row = OBJECT_ID.test(id) ? await prisma.experience.findFirst({ where: { id, ownerId } }) : null;
    if (!row) throw new Exception("Experiência não encontrada", 404);
    return row;
  }

  private async validate(ownerId: string, body: unknown): Promise<ExperienceInput> {
    const parsed = experienceSchema.safeParse(body);
    if (!parsed.success) throw new Exception(parsed.error.issues[0]?.message ?? "Dados inválidos", 400);
    const { projectId } = parsed.data;
    if (projectId && !(await prisma.project.findFirst({ where: { id: projectId, ownerId }, select: { id: true } }))) {
      throw new Exception("Projeto não encontrado", 400);
    }
    return parsed.data;
  }
}
