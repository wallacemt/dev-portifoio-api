import { env } from "../env";
import { prisma } from "../prisma/prismaClient";
import { TranslationService } from "../services/aiService";
import { devDebugger } from "../utils/devDebugger";
import { QuotaManager } from "../utils/quotaManager";
import { canTranslate, type EntityName, hasTranslatableText, pickTranslatableFields, sourceLanguageOf } from "./translatableFields";
import { type TranslationRow, TranslationRepository } from "./translationRepository";

const translationRepository = new TranslationRepository();
const translationService = new TranslationService();

const DEFAULT_BATCH_SIZE = 10;

export interface ProcessBatchResult {
  processed: number;
  failed: number;
  skippedByQuota: number;
}

// ponytail: Prisma model delegates don't share a common structural type, and
// this is the only caller — a narrow cast here is cheaper than a second
// abstraction layer over 7 delegates for one `findUnique` call.
type FindUniqueDelegate = { findUnique(args: { where: { id: string } }): Promise<Record<string, unknown> | null> };

function delegateFor(entity: EntityName): FindUniqueDelegate {
  return (prisma as unknown as Record<EntityName, FindUniqueDelegate>)[entity];
}

/**
 * Reads the *current* translatable fields of the source record — never the
 * `translation` row's own stale `fields` — so the worker always translates
 * today's content, not whatever it looked like when the job was enqueued.
 * Returns `null` when the source record itself is gone (deleted after being
 * enqueued but before `removeTranslations` cleaned it up) or may no longer
 * be sent to the provider (a review the owner took off the site).
 */
async function findSource(
  entity: EntityName,
  entityId: string
): Promise<{ fields: Record<string, unknown>; language: string } | null> {
  const record = await delegateFor(entity).findUnique({ where: { id: entityId } });
  if (!(record && canTranslate(entity, record))) return null;
  return { fields: pickTranslatableFields(entity, record), language: sourceLanguageOf(entity, record) };
}

async function processOne(row: TranslationRow): Promise<"done" | "failed"> {
  const entity = row.entity as EntityName;

  try {
    const source = await findSource(entity, row.entityId);
    if (!(source && hasTranslatableText(source.fields))) {
      // Record gone or without text: nothing left to translate, so drop the rows
      // instead of retrying them forever.
      await translationRepository.deleteForEntity(entity, row.entityId);
      return "done";
    }

    // `translateObject` never throws (ADR-06): on quota exhaustion, a missing
    // key, or exhausted retries it returns `succeeded: false` with the
    // *original* fields instead. That's the signal this job must be treated
    // as a failure (AC-07), not marked `done` with untranslated pt-BR
    // content — checked directly rather than diffing the payload, since a
    // legitimately unchanged translation (e.g. `skill.title: "MySQL"`, a
    // proper noun) is a real success, not a no-op.
    const { result, succeeded, failure } = await translationService.translateObject(source.fields, row.language, source.language);
    if (!succeeded) {
      // Só o código: a tela de traduções o explica em português.
      throw new Error(failure ?? "unavailable");
    }
    await translationRepository.markDone(row.id, result as Record<string, unknown>);
    return "done";
  } catch (error) {
    const attempts = row.attempts + 1;
    const message = error instanceof Error ? error.message : String(error);
    devDebugger(`[worker] failed ${entity}/${row.entityId}/${row.language} (attempt ${attempts})`, error, "warn");
    await translationRepository.markFailedAttempt(row.id, attempts, message);
    return "failed";
  }
}

/**
 * Pulls one batch of `pending` rows (oldest first) and translates each one,
 * gating every row against the worker's own shared-quota sub-ceiling
 * (`WORKER_DAILY_BUDGET`, ADR-04) — never the account-wide ceiling. Stops the
 * cycle the moment quota runs out rather than skipping row-by-row, since
 * every remaining row would fail the same check anyway.
 *
 * Never throws: a failure on one row increments its `attempts` (flipping to
 * `failed` at `MAX_ATTEMPTS`) and the loop moves on to the next row.
 */
export async function processPendingBatch(limit = DEFAULT_BATCH_SIZE): Promise<ProcessBatchResult> {
  const result: ProcessBatchResult = { processed: 0, failed: 0, skippedByQuota: 0 };
  const batch = await translationRepository.findPendingBatch(limit);

  for (const row of batch) {
    // biome-ignore lint/nursery/noAwaitInLoop: quota and jobs must be processed sequentially, same reasoning as aiService's chunk loop
    const canMakeRequest = !TranslationService.usesOpenRouter() || await QuotaManager.canMakeRequest(env.WORKER_DAILY_BUDGET);
    if (!canMakeRequest) {
      result.skippedByQuota += batch.length - result.processed - result.failed;
      break;
    }

    const outcome = await processOne(row);
    if (outcome === "done") result.processed++;
    else result.failed++;
  }

  return result;
}
