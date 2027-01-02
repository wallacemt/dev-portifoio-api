import { afterEach, describe, expect, it, mock } from "bun:test";
import { prisma } from "../prisma/prismaClient";
import { TranslationService } from "../services/aiService";
import { TranslationAdminService } from "../services/translationAdminService";
import { enqueueTranslation } from "./enqueueTranslation";
import { hasTranslatableText, pickTranslatableFields } from "./translatableFields";
import { TranslationRepository } from "./translationRepository";
import { processPendingBatch } from "./worker";

const ownerId = "685b41be6ba068f5fbe56d71";
const restore: (() => void)[] = [];

/** Troca um método e devolve o original no fim do teste. */
function fake<T extends object, K extends keyof T>(target: T, key: K, implementation: unknown) {
  const original = target[key];
  const double = mock(implementation as (...args: unknown[]) => unknown);
  target[key] = double as T[K];
  restore.push(() => {
    target[key] = original;
  });
  return double;
}

afterEach(() => {
  for (const undo of restore.splice(0).reverse()) undo();
});

const textless = { id: "a", ownerId, title: "Bola de fogo", translateTitle: false, note: null };
const repository = TranslationRepository.prototype;

describe("item sem texto para traduzir", () => {
  it("não conta vazio, nulo nem lista de textos vazios", () => {
    expect(hasTranslatableText(pickTranslatableFields("interest", textless))).toBe(false);
    expect(hasTranslatableText({ note: "  ", highlights: ["", " "] })).toBe(false);
    expect(hasTranslatableText({ note: "", highlights: ["x"] })).toBe(true);
  });

  it("não é enfileirado e as linhas antigas são apagadas", async () => {
    const remove = fake(repository, "deleteForEntity", async () => undefined);
    const upsert = fake(repository, "upsertPending", async () => undefined);
    await enqueueTranslation("interest", "a", textless);
    expect(remove).toHaveBeenCalledWith("interest", "a");
    expect(upsert).not.toHaveBeenCalled();
  });

  it("que já estava na fila sai dela sem chamar a IA", async () => {
    fake(repository, "findPendingBatch", async () => [{ id: "row", entity: "interest", entityId: "a", language: "en", attempts: 0 }]);
    fake(prisma.interest, "findUnique", async () => textless);
    const remove = fake(repository, "deleteForEntity", async () => undefined);
    const translate = fake(TranslationService.prototype, "translateObject", async () => ({ result: {}, succeeded: false }));
    const gate = fake(TranslationService, "usesOpenRouter", () => false);
    expect(await processPendingBatch()).toEqual({ processed: 1, failed: 0, skippedByQuota: 0 });
    expect(remove).toHaveBeenCalledWith("interest", "a");
    expect(translate).not.toHaveBeenCalled();
    expect(gate).toHaveBeenCalled();
  });
});

describe("motivo gravado pelo worker", () => {
  it.each(["quota", "not_configured", "invalid_response"] as const)("guarda o código %s", async (failure) => {
    fake(repository, "findPendingBatch", async () => [{ id: "row", entity: "interest", entityId: "a", language: "en", attempts: 2 }]);
    fake(prisma.interest, "findUnique", async () => ({ ...textless, note: "Jogo no domingo" }));
    fake(TranslationService, "usesOpenRouter", () => false);
    fake(TranslationService.prototype, "translateObject", async () => ({ result: {}, succeeded: false, failure }));
    const failed = fake(repository, "markFailedAttempt", async () => undefined);
    await processPendingBatch();
    expect(failed).toHaveBeenCalledWith("row", 3, failure);
  });
});

describe("tela de traduções", () => {
  const row = (entity: string, entityId: string, language = "en", lastError: string | null = "quota") => ({
    entity, entityId, language, lastError, updatedAt: new Date("2027-01-01T00:00:00Z"),
  });

  function withRows(rows: ReturnType<typeof row>[]) {
    fake(prisma.translation, "findMany", async () => rows);
    fake(prisma.translation, "count", async () => 4);
    fake(prisma.interest, "findMany", async () => [textless]);
    fake(prisma.project, "findMany", async () => [
      { id: "p", ownerId, title: "Meu projeto", description: "Texto", ignoreAttention: true },
      { id: "alheio", ownerId: "outro", title: "Segredo", description: "Texto" },
    ]);
    fake(prisma.review, "findMany", async () => [
      { id: "r", ownerId, status: "approved", name: "Fulana de Tal", message: "Recado privado", link: "https://exemplo.test/fulana" },
    ]);
  }

  it("agrupa por item, sem dados de avaliação nem itens de outro dono", async () => {
    withRows([row("project", "p"), row("project", "p", "es"), row("project", "alheio"), row("review", "r", "en", "texto cru"), row("interest", "a")]);
    const { pending, items } = await new TranslationAdminService().getOverview(ownerId);
    expect(pending).toBe(4);
    expect(items).toMatchObject([
      { entity: "project", name: "Meu projeto", languages: ["en", "es"], reason: "quota", ignored: true },
      { entity: "review", name: "Avaliação recebida", reason: "unknown" },
      { entity: "interest", name: "Bola de fogo", reason: "no_text" },
    ]);
    expect(JSON.stringify(items)).not.toMatch(/Fulana|Recado|exemplo\.test|Segredo|texto cru/);
  });

  it("tentar todas devolve à fila o que tem texto e limpa o resto", async () => {
    withRows([row("project", "p"), row("interest", "a")]);
    const update = fake(prisma.translation, "updateMany", async () => ({ count: 1 }));
    const remove = fake(prisma.translation, "deleteMany", async () => ({ count: 7 }));
    expect(await new TranslationAdminService().retry(ownerId)).toEqual({ queued: 1, resolved: 7 });
    expect(update).toHaveBeenCalledWith({ where: { entity: "project", entityId: "p", status: "failed" }, data: { status: "pending", attempts: 0, lastError: null } });
    expect(remove).toHaveBeenCalledWith({ where: { entity: "interest", entityId: "a" } });
  });

  it("recusa um item sem falha", async () => {
    withRows([]);
    await expect(new TranslationAdminService().retry(ownerId, { entity: "project", entityId: "p" })).rejects.toThrow("Não há falha");
  });
});
