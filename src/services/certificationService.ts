import type { certification as CertificationRow, Prisma } from "@prisma/client";
import { listPagination, type OwnerListFilters } from "../validations/ownerListValidation";
import { getUiTexts } from "../i18n";
import { CertificationRepository } from "../repository/certificationRepository";
import { applyTranslations } from "../translation/applyTranslations";
import { enqueueTranslation, removeTranslations } from "../translation/enqueueTranslation";
import { Exception } from "../utils/exception";
import { showsInTimeline } from "../utils/timelineRules";
import { CERTIFICATION_STATUS, certificationSchema } from "../validations/badgesValidation";

const STATUS_ORDER = ["in_progress", "planned", "obtained"];
const time = (date: Date | null, fallback: number) => date?.getTime() ?? fallback;

/** Registros antigos não têm os campos novos; a leitura entrega os defaults. */
function withDefaults(row: CertificationRow) {
  return {
    ...row,
    status: row.status ?? CERTIFICATION_STATUS[0],
    featured: row.featured ?? false,
    showInTimeline: showsInTimeline("certification", row),
  };
}

type CertificationView = ReturnType<typeof withDefaults>;

/** Em andamento, planejadas (previsão mais próxima antes) e obtidas (mais recente antes). */
function compare(a: CertificationView, b: CertificationView): number {
  return (
    STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
    time(a.targetDate, Number.MAX_SAFE_INTEGER) - time(b.targetDate, Number.MAX_SAFE_INTEGER) ||
    time(b.issueDate, 0) - time(a.issueDate, 0) ||
    a.id.localeCompare(b.id)
  );
}

export class CertificationService {
  private certificationRepository = new CertificationRepository();

  async findAllCertifications(ownerId: string, language?: string, filters: OwnerListFilters = {}) {
    if (!ownerId || ownerId === ":ownerId") {
      throw new Exception("ID de owner inválido", 400);
    }
    const texts = getUiTexts("certification", language);
    const pagination = listPagination(filters);
    const where: Prisma.certificationWhereInput = {
      ...(filters.search && { OR: [{ title: { contains: filters.search, mode: "insensitive" } }, { issuer: { contains: filters.search, mode: "insensitive" } }] }),
    };
    // ponytail: ordena e pagina em memória — o Mongo não ordena por status
    // customizado e um dono tem dezenas de certificações, não milhares.
    const rows = (await this.certificationRepository.findAllCertifications(ownerId, where)).map(withDefaults).sort(compare);
    const { skip, take, page, limit } = pagination;
    const visible = skip === undefined || take === undefined ? rows : rows.slice(skip, skip + take);
    const meta = pagination.enabled ? { page, limit, total: rows.length, hasNextPage: page * limit < rows.length } : undefined;
    const certifications = await applyTranslations("certification", visible, language);

    return { certifications, texts, ...(meta && { meta }) };
  }

  async findById(certificationId: string, language?: string) {
    if (!certificationId || certificationId === ":id") {
      throw new Exception("ID da certificação inválido", 400);
    }
    const certification = await this.certificationRepository.findById(certificationId);
    if (!certification) {
      throw new Exception("Certificação não encontrada", 404);
    }
    const [translated] = await applyTranslations("certification", [withDefaults(certification)], language);
    return translated;
  }

  async addCertification(input: Record<string, unknown>) {
    const created = await this.certificationRepository.addCertification(this.validate(input));
    await enqueueTranslation("certification", created.id, created);
    return withDefaults(created);
  }

  async updateCertification(patch: Record<string, unknown>, certificationId: string) {
    if (!certificationId || certificationId === ":id") {
      throw new Exception("ID da certificação inválido", 400);
    }

    const existing = await this.certificationRepository.findById(certificationId);
    if (!existing) {
      throw new Exception("Certificação não encontrada", 404);
    }

    const data = this.validate({ ...existing, ...patch, ownerId: existing.ownerId });
    const updated = await this.certificationRepository.updateCertification(data, certificationId);
    await enqueueTranslation("certification", updated.id, updated);
    return withDefaults(updated);
  }

  private validate(input: Record<string, unknown>) {
    const parsed = certificationSchema.safeParse(input);
    if (!parsed.success) {
      throw new Exception(parsed.error.issues[0]?.message ?? "Informe os dados corretamente", 400);
    }
    return parsed.data;
  }

  async deleteCertification(certificationId: string) {
    if (!certificationId || certificationId === ":id") {
      throw new Exception("ID da certificação inválido", 400);
    }

    const existingCertification = await this.certificationRepository.findById(certificationId);
    if (!existingCertification) {
      throw new Exception("Certificação não encontrada", 404);
    }

    const deleted = await this.certificationRepository.deleteCertification(certificationId);
    await removeTranslations("certification", certificationId);
    return deleted;
  }
}
