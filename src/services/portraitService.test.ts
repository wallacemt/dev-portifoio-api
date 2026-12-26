import { afterEach, describe, expect, it } from '@jest/globals';
import { prisma } from '../prisma/prismaClient';
import { defaultPortraits } from './portraitDefaults';
import { PortraitService } from './portraitService';

const ownerId = '685b41be6ba068f5fbe56d71';
const PHOTO = 'https://res.cloudinary.com/conta/image/upload/v1/portraits/a.jpg';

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

interface Row {
  id: string;
  ownerId: string;
  url: string;
  crop: { x: number; y: number; width: number; height: number } | null;
  alt: string;
  order: number;
}

/** Coleção em memória, com o que o service usa dela. */
function collection(rows: Row[]) {
  stub(prisma.owner, 'findUnique', () => Promise.resolve({ name: 'Ana' }));
  stub(prisma.portrait, 'findMany', () => Promise.resolve([...rows].sort((a, b) => a.order - b.order)));
  stub(prisma.portrait, 'count', () => Promise.resolve(rows.length));
  stub(prisma.portrait, 'createMany', ({ data }: { data: Row[] }) => {
    rows.push(...data.map((row) => ({ ...row, crop: null })));
    return Promise.resolve({ count: data.length });
  });
  stub(prisma.portrait, 'create', ({ data }: { data: Row }) => {
    const row = { ...data, id: `${rows.length}`.padStart(24, 'a') };
    rows.push(row);
    return Promise.resolve(row);
  });
  stub(prisma.portrait, 'update', ({ where, data }: { where: { id: string }; data: Partial<Row> }) =>
    Promise.resolve(Object.assign(rows.find(({ id }) => id === where.id) ?? {}, data))
  );
  stub(prisma.portrait, 'delete', ({ where }: { where: { id: string } }) => {
    rows.splice(rows.findIndex(({ id }) => id === where.id), 1);
    return Promise.resolve();
  });
  stub(prisma, '$transaction', (all: Promise<unknown>[]) => Promise.all(all));
  stub(prisma.translation, 'findMany', () => Promise.resolve([]));
  stub(prisma.translation, 'findUnique', () => Promise.resolve(null));
  stub(prisma.translation, 'upsert', () => Promise.resolve({}));
  stub(prisma.translation, 'deleteMany', () => Promise.resolve({ count: 0 }));
  return rows;
}
const photo = (id: string, order: number, extra: Partial<Row> = {}): Row => ({
  id: id.repeat(24),
  ownerId,
  url: PHOTO,
  crop: null,
  alt: 'Ana na praia',
  order,
  ...extra,
});

describe('PortraitService', () => {
  it('sem nada gravado, mostra as fotos de fábrica no idioma pedido', async () => {
    const rows = collection([]);
    const photos = await new PortraitService().findPublic(ownerId, 'en');
    expect(photos).toHaveLength(9);
    expect(photos[0]?.url).toBe('/landing/retrato-violino.jpg');
    expect(photos.every(({ alt }) => alt.length > 0 && !alt.includes('{name}'))).toBe(true);
    expect(rows).toHaveLength(0);
  });

  it('a primeira alteração grava as de fábrica, e a descrição intocada continua traduzida', async () => {
    const rows = collection([]);
    const service = new PortraitService();
    const ids = defaultPortraits('Ana').map(({ id }) => id);
    await service.reorder(ownerId, { ids: [...ids].reverse() });
    expect(rows).toHaveLength(9);
    const [first] = await service.findPublic(ownerId, 'en');
    expect(first).toEqual({ id: ids[8], url: '/landing/retrato-cobre.jpg', alt: defaultPortraits('Ana', 'en')[8]?.alt });
  });

  it('entrega a foto recortada e guarda a original', async () => {
    const crop = { x: 10, y: 20, width: 400, height: 500 };
    const rows = collection([photo('b', 0)]);
    const service = new PortraitService();
    await service.create(ownerId, { url: PHOTO, crop, alt: 'Ana no estúdio' });
    expect(rows[1]).toMatchObject({ url: PHOTO, crop, order: 1 });
    expect((await service.findPublic(ownerId))[1]?.url).toContain('/upload/c_crop,x_10,y_20,w_400,h_500/');
  });

  it('nunca remove a última foto', async () => {
    const rows = collection([photo('b', 0), photo('c', 1)]);
    const service = new PortraitService();
    await service.delete('b'.repeat(24), ownerId);
    await expect(service.delete('c'.repeat(24), ownerId)).rejects.toMatchObject({ status: 409 });
    expect(rows).toHaveLength(1);
  });

  it('trocar a foto descarta o recorte da anterior', async () => {
    const rows = collection([photo('b', 0, { crop: { x: 0, y: 0, width: 400, height: 500 } })]);
    await new PortraitService().update('b'.repeat(24), ownerId, { url: PHOTO.replace('a.jpg', 'b.jpg') });
    expect(rows[0]?.crop).toEqual({ unset: true } as never);
  });

  it('recusa ordem incompleta, imagem de outro site e foto sem descrição', async () => {
    collection([photo('b', 0), photo('c', 1)]);
    const service = new PortraitService();
    await expect(service.reorder(ownerId, { ids: ['b'.repeat(24)] })).rejects.toMatchObject({ status: 400 });
    await expect(service.create(ownerId, { url: 'https://exemplo.com/a.jpg', alt: 'Ana na praia' })).rejects.toMatchObject({ status: 400 });
    await expect(service.create(ownerId, { url: PHOTO, alt: '' })).rejects.toMatchObject({ status: 400 });
  });
});
