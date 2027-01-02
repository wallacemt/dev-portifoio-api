import { prisma } from "../prisma/prismaClient";
import {
  canTranslate,
  type EntityName,
  hasTranslatableText,
  isEntityName,
  pickTranslatableFields,
} from "../translation/translatableFields";
import { Exception } from "../utils/exception";
import { TRANSLATION_FAILURES } from "./aiService";

type Row = { entity: string; entityId: string; language: string; lastError: string | null; updatedAt: Date };
type Source = Record<string, unknown>;

export interface TranslationTarget {
  entity: string;
  entityId: string;
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function nameOf(entity: string, source: Source | undefined): string {
  if (!source) return "Item que não existe mais";
  // Nome, texto e link de quem avaliou são dados pessoais: não saem daqui.
  if (entity === "review") return "Avaliação recebida";
  if (entity === "owner") return "Perfil";
  if (entity === "experience") return [text(source.role), text(source.org)].filter(Boolean).join(" · ") || "Experiência sem nome";
  if (entity === "portrait") return text(source.alt) || "Foto sem descrição";
  return text(source.title) || "Item sem nome";
}

/** `gone` e `no_text` não voltam para a fila: tentar de novo só limpa o aviso. */
function reasonOf(entity: string, source: Source | undefined, lastError: string | null) {
  if (!(source && isEntityName(entity) && canTranslate(entity, source))) return "gone" as const;
  if (!hasTranslatableText(pickTranslatableFields(entity, source))) return "no_text" as const;
  return TRANSLATION_FAILURES.find((code) => code === lastError) ?? ("unknown" as const);
}

async function readSources(entity: EntityName, ids: string[]): Promise<Source[]> {
  const delegates = prisma as unknown as Record<EntityName, { findMany(args: object): Promise<Source[]> }>;
  return await delegates[entity].findMany({ where: { id: { in: ids } } });
}

export class TranslationAdminService {
  /** Falhas agrupadas por item. Registro de outro dono fica de fora; o que já sumiu aparece para ser limpo. */
  private async failedItems(ownerId: string) {
    const rows: Row[] = await prisma.translation.findMany({
      where: { status: "failed" },
      orderBy: { updatedAt: "desc" },
      select: { entity: true, entityId: true, language: true, lastError: true, updatedAt: true },
    });
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
      const key = `${row.entity}:${row.entityId}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }

    const ids = new Map<string, Set<string>>();
    for (const { entity, entityId } of rows) ids.set(entity, (ids.get(entity) ?? new Set()).add(entityId));
    const sources = new Map<string, Source>();
    await Promise.all(
      [...ids].map(async ([entity, set]) => {
        if (!isEntityName(entity)) return;
        for (const source of await readSources(entity, [...set])) sources.set(`${entity}:${source.id}`, source);
      })
    );

    return [...groups].flatMap(([key, group]) => {
      const [latest] = group as [Row, ...Row[]];
      const { entity, entityId } = latest;
      const source = sources.get(key);
      if (source && (entity === "owner" ? source.id : source.ownerId) !== ownerId) return [];
      return [
        {
          entity,
          entityId,
          name: nameOf(entity, source),
          languages: group.map(({ language }) => language).sort(),
          failedAt: latest.updatedAt.toISOString(),
          reason: reasonOf(entity, source, latest.lastError),
          ignored: entity === "project" && source?.ignoreAttention === true,
        },
      ];
    });
  }

  async getOverview(ownerId: string) {
    const [items, pending] = await Promise.all([
      this.failedItems(ownerId),
      prisma.translation.count({ where: { status: "pending" } }),
    ]);
    return { pending, items };
  }

  /** Sem `target`, vale para todas as falhas. As contagens são de traduções (item × idioma). */
  async retry(ownerId: string, target?: TranslationTarget) {
    const items = (await this.failedItems(ownerId)).filter(
      (item) => !target || (item.entity === target.entity && item.entityId === target.entityId)
    );
    if (target && !items.length) throw new Exception("Não há falha de tradução para este item", 404);

    const result = { queued: 0, resolved: 0 };
    for (const { entity, entityId, reason } of items) {
      const where = { entity, entityId, status: "failed" };
      if (reason === "gone" || reason === "no_text") {
        // biome-ignore lint/nursery/noAwaitInLoop: ação manual e rara do dono, poucos itens
        result.resolved += (await prisma.translation.deleteMany({ where: { entity, entityId } })).count;
      } else {
        // biome-ignore lint/nursery/noAwaitInLoop: idem
        result.queued += (await prisma.translation.updateMany({ where, data: { status: "pending", attempts: 0, lastError: null } })).count;
      }
    }
    return result;
  }
}
