import { createHmac, randomBytes } from 'node:crypto';
import type { review } from '@prisma/client';
import { env } from '../env';
import { getUiTexts } from '../i18n';
import { prisma } from '../prisma/prismaClient';
import { applyTranslations } from '../translation/applyTranslations';
import {
  enqueueTranslation,
  removeTranslations,
} from '../translation/enqueueTranslation';
import { Exception } from '../utils/exception';
import { assertLeadRateLimit } from '../utils/leadRateLimit';
import {
  reviewCreateSchema,
  reviewListSchema,
  reviewStatusSchema,
} from '../validations/reviewValidation';

const OBJECT_ID = /^[a-f\d]{24}$/i;
const MIN_ELAPSED_MS = 3000;
/** Fila cheia sem o dono olhar é sinal de abuso: para de aceitar em vez de crescer sem limite. */
const MAX_PENDING = 200;
/** Sem a chave dos leads, o hash vale só para este processo: basta para limitar tentativas. */
const HASH_KEY = env.LEAD_HMAC_KEY ?? randomBytes(32);

const hashIp = (ip: string) =>
  createHmac('sha256', HASH_KEY).update(`review:${ip}`).digest('hex');

function isBot(body: unknown): boolean {
  const { website, elapsedMs } = (body ?? {}) as {
    website?: unknown;
    elapsedMs?: unknown;
  };
  return (
    Boolean(website) ||
    typeof elapsedMs !== 'number' ||
    elapsedMs < MIN_ELAPSED_MS
  );
}

function toPublic({
  id,
  name,
  role,
  relationship,
  aspect,
  message,
  link,
  language,
  figure,
  color,
  createdAt,
}: review) {
  return {
    id,
    name,
    role,
    relationship,
    aspect,
    message,
    link,
    language,
    figure,
    color,
    createdAt,
  };
}

/** Recados de colegas e clientes. Nada aparece no site antes de o dono aprovar. */
export class ReviewService {
  async findPublic(ownerId: string, query: Record<string, unknown> = {}) {
    if (!OBJECT_ID.test(ownerId))
      throw new Exception('ID de owner inválido', 400);
    const parsed = reviewListSchema.safeParse(query);
    if (!parsed.success) throw new Exception('Filtro inválido', 400);
    const { page, limit, language, ...filter } = parsed.data;
    const where = { ownerId, status: 'approved', ...filter };
    const skip = (page - 1) * limit;
    const [rows, total] = await Promise.all([
      // O id desempata recados do mesmo instante: sem ele, um poderia repetir entre as páginas.
      prisma.review.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      prisma.review.count({ where }),
    ]);
    // São palavras de outra pessoa: quem lê a tradução recebe também o original.
    const originals = rows.map(toPublic);
    const shown = await applyTranslations('review', originals, language);
    return {
      reviews: shown.map((item, index) => {
        const { message, role } = originals[index] ?? item;
        return {
          ...item,
          original: item.message === message ? null : { message, role },
        };
      }),
      meta: { page, limit, total, hasNextPage: skip + rows.length < total },
      texts: getUiTexts('reviews', language),
    };
  }

  /** O robô recebe a mesma resposta de um envio real e não aprende nada. */
  async create(body: unknown, ip: string): Promise<void> {
    if (isBot(body)) return;
    const parsed = reviewCreateSchema.safeParse(body);
    if (!parsed.success) {
      const fields = parsed.error.issues.map(({ path, code }) => ({
        field: String(path[0] ?? ''),
        code,
      }));
      throw new Exception('validation_failed', 400, { fields });
    }
    // Depois da validação: corrigir um campo não gasta uma tentativa.
    await assertLeadRateLimit('review', hashIp(ip));
    const owner = await prisma.owner.findFirst({ select: { id: true } });
    if (!owner) throw new Exception('unavailable', 503);
    const pending = await prisma.review.count({
      where: { ownerId: owner.id, status: 'pending' },
    });
    if (pending >= MAX_PENDING) throw new Exception('unavailable', 503);
    const { consent: _consent, ...data } = parsed.data;
    await prisma.review.create({
      data: {
        ...data,
        status: 'pending',
        consentAt: new Date(),
        ownerId: owner.id,
      },
    });
  }

  findAll(ownerId: string) {
    return prisma.review.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateStatus(
    id: string,
    ownerId: string,
    body: unknown
  ): Promise<review> {
    const parsed = reviewStatusSchema.safeParse(body);
    if (!parsed.success) throw new Exception('Situação inválida', 400);
    await this.findOwned(id, ownerId);
    const updated = await prisma.review.update({
      where: { id },
      data: { status: parsed.data.status },
    });
    // Só o que foi aprovado vai para a IA; o que sai do site perde as traduções.
    if (updated.status === 'approved')
      await enqueueTranslation('review', id, updated);
    else await removeTranslations('review', id);
    return updated;
  }

  async delete(id: string, ownerId: string): Promise<void> {
    await this.findOwned(id, ownerId);
    await prisma.review.delete({ where: { id } });
    await removeTranslations('review', id);
  }

  private async findOwned(id: string, ownerId: string): Promise<void> {
    const row = OBJECT_ID.test(id)
      ? await prisma.review.findFirst({
          where: { id, ownerId },
          select: { id: true },
        })
      : null;
    if (!row) throw new Exception('Avaliação não encontrada', 404);
  }
}
