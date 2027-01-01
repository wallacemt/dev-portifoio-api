import { expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'dotenv';
import { z } from 'zod';
import { env } from '../env';
import { SUPPORTED_LANGUAGES } from '../i18n';
import { getOperationsOverview } from '../services/operationsService';
import { FieldCrypto } from '../utils/fieldCrypto';
import { verifyPassword } from '../utils/hash';
import { INTEREST_CATEGORIES } from '../validations/interestValidation';
import { fakeOpsResponse } from './fakeOps';
import { buildLocalFixtures, parseScenario } from './localFixtures';
import { prisma } from './prismaClient';
import { prepareSeed } from './seedLocal';

const config = parse(
  readFileSync(resolve(__dirname, '../../.env.local.example'))
);
const now = new Date('2027-01-01T12:00:00Z');
const crypto = new FieldCrypto({
  keys: config.LEAD_ENCRYPTION_KEYS ?? '',
  currentKeyId: config.LEAD_ENCRYPTION_KEY_ID ?? '',
  hmacKey: config.LEAD_HMAC_KEY ?? '',
});
const credentials = {
  email: config.LOCAL_OWNER_EMAIL ?? '',
  passwordHash: 'hash-simulado',
  secretWordHash: 'hash-simulado',
};

test('cheio cobre conteúdo, estados de pendência e contatos cifrados', () => {
  const data = buildLocalFixtures('cheio', credentials, now, crypto);
  expect(data.projects.length).toBeGreaterThanOrEqual(25);
  expect(data.projects.some(({ activate }) => !activate)).toBe(true);
  expect(
    data.projects.some(
      ({ activate, screenshots }) => activate && !screenshots.length
    )
  ).toBe(true);
  expect(
    data.projects.some(({ activate, deployment }) => activate && !deployment)
  ).toBe(true);
  expect(data.projects.some(({ title }) => title.length > 70)).toBe(true);
  expect(data.projects.filter(({ stackName }) => stackName)).toHaveLength(6);
  expect(
    data.projects.filter(({ stackName }) => !stackName).length
  ).toBeGreaterThan(15);
  const covers = data.projects.flatMap(({ previewImage }) =>
    previewImage ? [previewImage] : []
  );
  expect(new Set(covers).size).toBe(5);
  for (const cover of covers) {
    expect(cover).toStartWith('data:image/svg+xml,');
    expect(z.string().url().safeParse(cover).success).toBe(true);
  }
  expect(data.projects.some(({ healthUrl }) => healthUrl)).toBe(true);
  expect(data.interests.map(({ category }) => category)).toEqual([
    ...INTEREST_CATEGORIES,
  ]);
  expect(data.leads).toHaveLength(60);
  expect(new Set(data.leads.map(({ kind }) => kind))).toEqual(
    new Set(['recruiter', 'project'])
  );
  expect(new Set(data.leads.map(({ language }) => language))).toEqual(
    new Set(SUPPORTED_LANGUAGES)
  );
  expect(new Set(data.leads.map(({ status }) => status))).toEqual(
    new Set(['new', 'seen', 'replied', 'archived'])
  );
  expect(data.leads.some(({ spamCheck }) => spamCheck === 'unverified')).toBe(
    true
  );
  expect(data.leads.some(({ notifyStatus }) => notifyStatus === 'failed')).toBe(
    true
  );
  expect(
    data.leads.some(
      ({ retainedUntil, purgeAfter }) =>
        retainedUntil && retainedUntil === purgeAfter
    )
  ).toBe(true);
  const [lead] = data.leads;
  if (!(lead && 'description' in lead))
    throw new Error('Contato de projeto ausente.');
  const email = crypto.decrypt('email', lead.email);
  expect(email).toEndWith('@exemplo.test');
  expect(lead.email).not.toContain(email);
  expect(lead.emailHash).toBe(crypto.hmac(email));
  expect(
    crypto.decrypt('description', lead.description ?? '').length
  ).toBeGreaterThan(2000);
  expect(
    data.certifications.some(({ targetDate }) => targetDate && targetDate < now)
  ).toBe(true);
  expect(
    data.certifications.some(
      ({ expirationDate }) => expirationDate && expirationDate < now
    )
  ).toBe(true);
  expect(
    data.certifications.some(
      ({ expirationDate }) => expirationDate && expirationDate > now
    )
  ).toBe(true);
  expect(new Set(data.reviews.map(({ status }) => status))).toEqual(
    new Set(['pending', 'approved', 'rejected'])
  );
  expect(new Set(data.translations.map(({ status }) => status))).toEqual(
    new Set(['done', 'failed', 'pending'])
  );
  expect(data.owner.pricing?.lastMarketReview.getTime()).toBeLessThan(
    now.getTime() - 180 * 86_400_000
  );
});

test('vazio contém apenas o dono e o login usa o hash da API', async () => {
  const { owner, ...collections } = await prepareSeed(
    config.DATABASE_URL ?? '',
    config,
    'vazio'
  );
  expect(Object.values(collections).every((rows) => rows.length === 0)).toBe(
    true
  );
  expect(owner.pricing).toBeUndefined();
  expect(owner.email).toBe(credentials.email);
  expect(
    await verifyPassword(owner.password, config.LOCAL_OWNER_PASSWORD ?? '')
  ).toBe(true);
  const secretWord = config.LOCAL_OWNER_SECRET_WORD ?? '';
  expect(await verifyPassword(owner.secretWord, secretWord)).toBe(true);
  expect(JSON.stringify(owner)).not.toContain(secretWord);
});

test('o seed recusa ambiente sem a palavra secreta', async () => {
  const { LOCAL_OWNER_SECRET_WORD: _, ...incomplete } = config;
  await expect(
    prepareSeed(config.DATABASE_URL ?? '', incomplete, 'vazio')
  ).rejects.toThrow('LOCAL_OWNER_*');
});

test('o dono usa o ID padrão do site em todos os registros', () => {
  const siteOwnerId = '685b41be6ba068f5fbe56d71';
  const { owner, ...collections } = buildLocalFixtures(
    'cheio',
    credentials,
    now,
    crypto
  );
  expect(owner.id).toBe(siteOwnerId);
  const ownerIds = Object.values(collections)
    .flat()
    .flatMap((row) => ('ownerId' in row ? [row.ownerId] : []));
  expect(new Set(ownerIds)).toEqual(new Set([siteOwnerId]));
});

test('toda imagem do seed é URL absoluta, menos as fotos do próprio site', () => {
  for (const scenario of ['cheio', 'em-dia'] as const) {
    const data = buildLocalFixtures(scenario, credentials, now, crypto);
    const images = [
      'avatar' in data.owner ? data.owner.avatar : undefined,
      ...data.projects.flatMap(({ previewImage, screenshots }) => [
        ...(previewImage ? [previewImage] : []),
        ...screenshots,
      ]),
      ...data.skills.map(({ image }) => image),
      ...data.formations.map(({ image }) => image),
      ...data.certifications.map(({ badgeImageUrl }) => badgeImageUrl),
    ];
    for (const image of images)
      expect(z.string().url().safeParse(image).success).toBe(true);
    expect(data.portraits.every(({ url }) => url.startsWith('/'))).toBe(true);
  }
});

test('a central de projetos mostra cada situação com o fakeOps', async () => {
  const { projects } = buildLocalFixtures('cheio', credentials, now, crypto);
  const originalEnv = { ...env };
  const originalFindMany = prisma.project.findMany;
  Object.assign(env, {
    CMS_API_URL: config.CMS_API_URL,
    CMS_API_KEY: config.CMS_API_KEY,
    CMS_ENVIRONMENT_ID: config.CMS_ENVIRONMENT_ID,
    ALERTMANAGER_URL: config.ALERTMANAGER_URL,
  });
  Object.assign(prisma.project, {
    findMany: () => Promise.resolve(projects),
  });
  const request = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      (input: Parameters<typeof fetch>[0]) =>
        Promise.resolve(fakeOpsResponse(new Request(String(input)))),
      { preconnect: globalThis.fetch.preconnect }
    )
  );
  try {
    const overview = await getOperationsOverview(
      '685b41be6ba068f5fbe56d71',
      true
    );
    expect(overview.projects.slice(0, 6).map(({ status }) => status)).toEqual([
      'online',
      'degraded',
      'offline',
      'degraded',
      'offline',
      'online',
    ]);
    expect(overview.projects[1]?.alerts).toMatchObject([
      { severity: 'warning' },
    ]);
    expect(overview.projects[4]?.missingContainers).toEqual([
      'feira-local-worker',
    ]);
    expect(
      overview.projects.slice(6).every(({ status }) => status === 'unknown')
    ).toBe(true);
    expect(overview.unassignedStacks).toMatchObject([
      { name: 'tarefas-local', status: 'online', alerts: [] },
      {
        name: 'backup-local',
        status: 'degraded',
        alerts: [{ severity: 'critical' }],
      },
    ]);
  } finally {
    request.mockRestore();
    Object.assign(env, originalEnv);
    prisma.project.findMany = originalFindMany;
  }
});

test('em-dia tem conteúdo e nenhuma pendência', () => {
  const data = buildLocalFixtures('em-dia', credentials, now, crypto);
  expect(
    Object.entries(data)
      .filter(([key]) => key !== 'owner')
      .every(([, rows]) => Array.isArray(rows) && rows.length)
  ).toBe(true);
  expect(
    data.projects.every(
      ({ activate, deployment, screenshots }) =>
        activate && deployment && screenshots.length
    )
  ).toBe(true);
  expect(
    data.leads.every(
      ({ status, notifyStatus, spamCheck }) =>
        status === 'replied' &&
        notifyStatus === 'sent' &&
        spamCheck === 'passed'
    )
  ).toBe(true);
  expect(data.reviews.every(({ status }) => status === 'approved')).toBe(true);
  expect(data.translations.every(({ status }) => status === 'done')).toBe(true);
  expect(
    data.certifications.every(
      ({ targetDate, expirationDate }) =>
        (!targetDate || targetDate >= now) &&
        (!expirationDate || expirationDate >= now)
    )
  ).toBe(true);
  expect(data.owner.pricing?.lastMarketReview.getTime()).toBeGreaterThan(
    now.getTime() - 180 * 86_400_000
  );
});

test('valida o cenário e usa cheio por padrão', () => {
  expect(parseScenario([])).toBe('cheio');
  expect(parseScenario(['--cenario', 'vazio'])).toBe('vazio');
  expect(parseScenario(['--cenario=em-dia'])).toBe('em-dia');
  expect(() => parseScenario(['--cenario', 'outro'])).toThrow();
  expect(() => parseScenario(['--force-reset'])).toThrow();
});
