import { resolve } from 'node:path';
import type { Prisma } from '@prisma/client';
import { FieldCrypto } from '../utils/fieldCrypto';
import { hashPassword } from '../utils/hash';
import { localDatabaseUrl } from './localDatabase';
import { buildLocalFixtures, type parseScenario } from './localFixtures';

export async function prepareSeed(
  url: string,
  localEnv: Record<string, string>,
  scenario: ReturnType<typeof parseScenario>
) {
  localDatabaseUrl(url);
  const {
    LOCAL_OWNER_EMAIL: email,
    LOCAL_OWNER_PASSWORD: password,
    LOCAL_OWNER_SECRET_WORD: secretWord,
    LEAD_ENCRYPTION_KEYS: keys,
    LEAD_ENCRYPTION_KEY_ID: currentKeyId,
    LEAD_HMAC_KEY: hmacKey,
  } = localEnv;
  if (
    !(
      email?.endsWith('@exemplo.test') &&
      password &&
      secretWord &&
      keys &&
      currentKeyId &&
      hmacKey
    )
  ) {
    throw new Error(
      'Preencha o login fictício (LOCAL_OWNER_*) e as chaves LEAD_* como em .env.local.example.'
    );
  }
  const crypto = new FieldCrypto({ keys, currentKeyId, hmacKey });
  return buildLocalFixtures(
    scenario,
    {
      email,
      passwordHash: await hashPassword(password),
      secretWordHash: await hashPassword(secretWord),
    },
    new Date(),
    crypto
  );
}

export async function writeSeed(
  url: string,
  data: Awaited<ReturnType<typeof prepareSeed>>
) {
  const datasourceUrl = localDatabaseUrl(url);
  const generated = resolve(
    __dirname,
    '../../node_modules/.portfolio-local/client/index.js'
  );
  const { PrismaClient } = (await import(
    generated
  )) as typeof import('@prisma/client');
  const prisma = new PrismaClient({ datasourceUrl });
  try {
    const write = async (tx: Prisma.TransactionClient) => {
      await tx.owner.create({ data: data.owner });
      if (data.projects.length) {
        await tx.project.createMany({ data: data.projects });
        await tx.skill.createMany({ data: data.skills });
        await tx.experience.createMany({ data: data.experiences });
        await tx.formation.createMany({ data: data.formations });
        await tx.certification.createMany({ data: data.certifications });
        await tx.interest.createMany({ data: data.interests });
        await tx.service.createMany({ data: data.services });
        await tx.review.createMany({ data: data.reviews });
        await tx.lead.createMany({ data: data.leads });
        await tx.translation.createMany({ data: data.translations });
        await tx.portrait.createMany({ data: data.portraits });
      }
    };
    await prisma.$transaction(write, { timeout: 60_000, maxWait: 15_000 });
    process.stdout.write(
      `Banco local preparado com ${data.projects.length} projetos e ${data.leads.length} contatos.\n`
    );
  } finally {
    await prisma.$disconnect();
  }
}
