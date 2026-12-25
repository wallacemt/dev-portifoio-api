import type { Prisma } from '@prisma/client';
import { env } from '../env';
import { prisma } from '../prisma/prismaClient';
import {
  type DecryptedLead,
  LeadRepository,
} from '../repository/leadRepository';
import { devDebugger } from '../utils/devDebugger';
import { isLeadCryptoConfigured } from '../utils/leadCrypto';
import { confirmationEmail, isEmailAddress, ownerEmail } from './leadEmails';
import { EmailError, isEmailConfigured, sendEmail } from './resendClient';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** O formulário manda os detalhes logo depois do contato: esperar um pouco junta tudo em um aviso só. */
const SETTLE_MS = 8000;
const SWEEP_MS = 20_000;
const SWEEP_BATCH = 10;
const CLAIM_MS = 2 * MINUTE_MS;
const MAX_ATTEMPTS = 10;
const MAX_BACKOFF_MIN = 60;
/** Contato mais antigo que isto não gera aviso sozinho: evita uma enxurrada quando o e-mail é configurado. */
const MAX_AGE_MS = 72 * HOUR_MS;
/** Agradecer dias depois soaria estranho. */
const THANKS_AGE_MS = 24 * HOUR_MS;

const repository = new LeadRepository();

/** O que ainda falta enviar e não está nas mãos de outra execução. */
export function dueWhere(now: number): Prisma.leadWhereInput {
  return {
    notifyNextAt: { lte: new Date(now) },
    AND: [
      {
        OR: [
          { notifyStatus: 'pending' },
          { notifyStatus: 'sent', enrichNotifyPending: true },
        ],
      },
      // No MongoDB, campo ausente não é igual a null.
      {
        OR: [
          { notifyClaimedAt: { isSet: false } },
          { notifyClaimedAt: null },
          { notifyClaimedAt: { lt: new Date(now - CLAIM_MS) } },
        ],
      },
    ],
  };
}

const save = (id: string, data: Prisma.leadUpdateManyMutationInput) =>
  prisma.lead.updateMany({ where: { id }, data });

function deservesThanks(lead: DecryptedLead, now: number) {
  return (
    env.LEAD_CONFIRMATION_ENABLED &&
    !lead.confirmationSentAt &&
    lead.spamCheck === 'passed' &&
    lead.archivedReason !== 'spam' &&
    isEmailAddress(lead.email) &&
    now - lead.createdAt.getTime() < THANKS_AGE_MS
  );
}

/** O dono primeiro: se a cota do dia acabar, o aviso a ele é o que não pode faltar. Cada passo enviado fica gravado. */
async function sendMissing(lead: DecryptedLead) {
  const owner = await prisma.owner.findUnique({
    where: { id: lead.ownerId },
    select: {
      name: true,
      email: true,
      responseTimeHours: true,
      cvLinkPT: true,
      cvLinkEN: true,
    },
  });
  if (!owner) throw new EmailError('Dono não encontrado', false);
  const inbox = env.LEAD_NOTIFY_TO ?? owner.email;

  if (!lead.ownerEmailSentAt) {
    const ownerEmailId = await sendEmail(
      ownerEmail(lead, inbox),
      `lead/${lead.id}/owner`
    );
    // Só dá os detalhes por avisados se eles já estavam neste e-mail.
    await save(lead.id, {
      ownerEmailSentAt: new Date(),
      ownerEmailId,
      ...(lead.enrichedAt && { enrichNotifyPending: false }),
    });
  } else if (lead.enrichNotifyPending) {
    await sendEmail(ownerEmail(lead, inbox, true), `lead/${lead.id}/enriched`);
    await save(lead.id, {
      enrichNotifyPending: false,
      enrichEmailSentAt: new Date(),
    });
  }
  if (deservesThanks(lead, Date.now())) {
    await sendEmail(
      confirmationEmail(lead, owner, env.LEAD_REPLY_TO ?? owner.email),
      `lead/${lead.id}/confirm`
    );
    await save(lead.id, { confirmationSentAt: new Date() });
  }
}

export async function notifyLead(id: string): Promise<void> {
  if (!(isEmailConfigured() && isLeadCryptoConfigured())) return;
  const now = Date.now();
  const claim = await prisma.lead.updateMany({
    where: { id, ...dueWhere(now) },
    data: { notifyClaimedAt: new Date(now) },
  });
  if (claim.count !== 1) return;
  const lead = await repository.findForNotification(id);
  if (!lead) return;
  try {
    await sendMissing(lead);
    await save(id, {
      notifyStatus: 'sent',
      notifyAttempts: 0,
      notifyLastError: null,
      notifyClaimedAt: null,
    });
  } catch (error) {
    const known = error instanceof EmailError;
    const attempts = lead.notifyAttempts + 1;
    const again = (known ? error.retry : true) && attempts < MAX_ATTEMPTS;
    await save(id, {
      notifyStatus: again ? 'pending' : 'failed',
      notifyAttempts: attempts,
      notifyNextAt: new Date(
        now + Math.min(2 ** attempts, MAX_BACKOFF_MIN) * MINUTE_MS
      ),
      notifyLastError: known ? error.message : 'Erro interno ao enviar',
      notifyClaimedAt: null,
    });
  }
}

const logFailure = (error: unknown) =>
  devDebugger('Aviso de contato falhou', error, 'error');

/** Não atrasa a resposta a quem enviou. Se a API cair antes, a varredura envia. */
export function scheduleLeadNotification(id: string): void {
  if (!isEmailConfigured()) return;
  setTimeout(() => notifyLead(id).catch(logFailure), SETTLE_MS).unref();
}

export async function sweepLeadNotifications(now = Date.now()): Promise<void> {
  const due = await prisma.lead.findMany({
    where: {
      ...dueWhere(now),
      createdAt: {
        gt: new Date(now - MAX_AGE_MS),
        lt: new Date(now - 2 * SETTLE_MS),
      },
    },
    orderBy: { createdAt: 'asc' },
    take: SWEEP_BATCH,
    select: { id: true },
  });
  // Um por vez: o Resend limita as chamadas por segundo.
  // biome-ignore lint/nursery/noAwaitInLoop: envio em sequência é intencional.
  for (const { id } of due) await notifyLead(id);
}

/** Fica na API, e não no worker: só ela tem as chaves que abrem os contatos. */
export function startLeadNotifier(): void {
  if (!(isEmailConfigured() && isLeadCryptoConfigured())) return;
  let running = false;
  setInterval(() => {
    if (running) return;
    running = true;
    sweepLeadNotifications()
      .catch(logFailure)
      .finally(() => {
        running = false;
      });
  }, SWEEP_MS).unref();
}
