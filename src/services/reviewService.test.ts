import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { prisma } from '../prisma/prismaClient';
import { ReviewService } from './reviewService';

const restores: (() => void)[] = [];
afterEach(() => {
  for (const restore of restores.splice(0)) restore();
});

function stub<T extends object, K extends keyof T>(
  target: T,
  key: K,
  impl: unknown
) {
  const original = target[key];
  target[key] = impl as T[K];
  restores.push(() => {
    target[key] = original;
  });
}

const OWNER = 'a'.repeat(24);
const ID = 'b'.repeat(24);

function setup(pending = 0) {
  const create = jest.fn(
    async (_args: { data: Record<string, unknown> }) => ({})
  );
  stub(prisma.review, 'create', create);
  stub(prisma.review, 'count', async () => pending);
  stub(prisma.owner, 'findFirst', async () => ({ id: OWNER }));
  return create;
}

let client = 0;
const valid = {
  name: 'Ana Maria',
  relationship: 'colleague',
  aspect: 'developer',
  message: 'Entrega o que combina e explica bem as decisões.',
  language: 'pt',
  consent: true,
  elapsedMs: 9000,
};
const send = (overrides: object = {}, ip = `10.2.0.${++client}`) =>
  new ReviewService().create({ ...valid, ...overrides }, ip);

describe('ReviewService', () => {
  it('always stores a new review as pending, with the consent date', async () => {
    const create = setup();
    await send({ status: 'approved', role: '', link: '' });
    const data = create.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({
      status: 'pending',
      name: 'Ana Maria',
      role: null,
      link: null,
      ownerId: OWNER,
    });
    expect(data?.consentAt).toBeInstanceOf(Date);
    expect(data).not.toHaveProperty('elapsedMs');
    expect(data).not.toHaveProperty('consent');
  });

  it('answers bots like a real submission, without writing', async () => {
    const create = setup();
    for (const bot of [
      { website: 'x' },
      { elapsedMs: 100 },
      { elapsedMs: undefined },
    ]) {
      // biome-ignore lint/nursery/noAwaitInLoop: em ordem, um por vez.
      await send(bot);
    }
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects missing consent, short messages and non-http links', async () => {
    const create = setup();
    for (const [field, value] of [
      ['consent', false],
      ['message', 'Bom.'],
      ['link', 'javascript:alert(1)'],
      ['aspect', 'x'],
    ] as const) {
      // biome-ignore lint/nursery/noAwaitInLoop: em ordem, um por vez.
      await expect(send({ [field]: value })).rejects.toMatchObject({
        status: 400,
        details: { fields: [expect.objectContaining({ field })] },
      });
    }
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps the chosen print and color, and ignores unknown ones', async () => {
    const create = setup();
    await send({ figure: 'gato', color: 'azul' });
    await send({ figure: '<svg>', color: 'red' });
    await send();
    expect(
      create.mock.calls.map(([{ data }]) => [data.figure, data.color])
    ).toEqual([
      ['gato', 'azul'],
      [null, null],
      [null, null],
    ]);
  });

  it('strips control and direction characters', async () => {
    const create = setup();
    await send({ name: 'Ana\u202E Maria\u0007' });
    expect(create.mock.calls[0]?.[0].data.name).toBe('Ana Maria');
  });

  it('limits repeated submissions from the same address and a full queue', async () => {
    setup();
    for (let i = 0; i < 3; i++) {
      // biome-ignore lint/nursery/noAwaitInLoop: a contagem depende da ordem.
      await send({}, '10.3.0.1');
    }
    await expect(send({}, '10.3.0.1')).rejects.toMatchObject({ status: 429 });
    setup(200);
    await expect(send()).rejects.toMatchObject({ status: 503 });
  });

  it('publishes only approved reviews, without internal fields', async () => {
    const findMany = jest.fn(async (_args: { where: object }) => [
      {
        id: ID,
        ...valid,
        status: 'approved',
        ownerId: OWNER,
        consentAt: new Date(),
        createdAt: new Date(),
      },
    ]);
    stub(prisma.review, 'findMany', findMany);
    stub(prisma.review, 'count', async () => 1);
    const { reviews, texts } = await new ReviewService().findPublic(OWNER, {
      language: 'en',
    });
    expect(findMany.mock.calls[0]?.[0].where).toEqual({
      ownerId: OWNER,
      status: 'approved',
    });
    expect(reviews[0]).not.toHaveProperty('consentAt');
    expect(reviews[0]).not.toHaveProperty('ownerId');
    expect(texts.write).toBe('Leave a note');
  });

  it('pages and filters the public list, and refuses unknown filters', async () => {
    const findMany = jest.fn(
      async (_args: { where: object; skip: number; take: number }) => [
        { id: ID, ...valid, status: 'approved' },
      ]
    );
    stub(prisma.review, 'findMany', findMany);
    stub(prisma.review, 'count', async () => 30);
    const { meta } = await new ReviewService().findPublic(OWNER, {
      page: '2',
      limit: '24',
      aspect: 'person',
      status: 'pending',
    });
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { status: 'approved', aspect: 'person' },
      skip: 24,
      take: 24,
    });
    expect(meta).toEqual({ page: 2, limit: 24, total: 30, hasNextPage: true });
    for (const bad of [
      { aspect: 'x' },
      { page: '0' },
      { limit: '500' },
      { aspect: { ne: 'x' } },
    ]) {
      // biome-ignore lint/nursery/noAwaitInLoop: em ordem, um por vez.
      await expect(
        new ReviewService().findPublic(OWNER, bad)
      ).rejects.toMatchObject({ status: 400 });
    }
  });

  it('refuses to change a review from another owner or to an unknown status', async () => {
    stub(prisma.review, 'findFirst', async () => null);
    await expect(
      new ReviewService().updateStatus(ID, OWNER, { status: 'approved' })
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      new ReviewService().updateStatus(ID, OWNER, { status: 'x' })
    ).rejects.toMatchObject({ status: 400 });
  });
});
