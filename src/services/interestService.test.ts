import { afterEach, describe, expect, it } from '@jest/globals';
import { prisma } from '../prisma/prismaClient';
import { InterestService } from './interestService';

const ownerId = '685b41be6ba068f5fbe56d71';
const row = (id: string, status: string | null) => ({
  id,
  ownerId,
  category: 'book',
  title: id,
  status,
  active: true,
});

const restores: (() => void)[] = [];
afterEach(() => {
  for (const restore of restores.splice(0)) restore();
});
function stub(target: object, key: string, impl: unknown) {
  const bag = target as Record<string, unknown>;
  const original = bag[key];
  bag[key] = impl;
  restores.push(() => {
    bag[key] = original;
  });
}

describe('InterestService.findPublic', () => {
  it('mostra todo item ativo, também sem status ou concluído, sem repetir', async () => {
    const now = Array.from({ length: 7 }, (_, i) => row(`agora-${i}`, 'now'));
    let where: unknown;
    stub(prisma.interest, 'findMany', (query: { where: unknown }) => {
      where = query.where;
      return Promise.resolve([
        ...now,
        row('favorito', 'favorite'),
        row('sem-status', null),
        row('concluido', 'done'),
      ]);
    });
    stub(prisma.owner, 'findUnique', () =>
      Promise.resolve({ id: ownerId, manifesto: null })
    );

    const result = await new InterestService().findPublic(ownerId, 'pt');
    expect(where).toEqual({ ownerId, active: true });
    expect(result.now).toHaveLength(6);
    expect(result.favorites.map(({ id }) => id)).toEqual(['favorito']);
    expect(result.others.map(({ id }) => id)).toEqual([
      'agora-6',
      'sem-status',
      'concluido',
    ]);
  });
});
