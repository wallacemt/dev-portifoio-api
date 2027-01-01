import { expect, test } from 'bun:test';
import { localDatabaseUrl } from './localDatabase';
import { prepareSeed, writeSeed } from './seedLocal';

test.each(['127.0.0.1', 'localhost', '[::1]'])(
  'aceita apenas um host literal de loopback: %s',
  (host) => {
    expect(
      localDatabaseUrl(`mongodb://${host}:27018/portfolio_local?replicaSet=rs0`)
    ).toBe(
      `mongodb://${host}:27018/portfolio_local?replicaSet=rs0&directConnection=true`
    );
  }
);

test.each([
  undefined,
  '',
  'mongodb+srv://localhost/portfolio_local',
  'mongodb://localhost:27018,127.0.0.1:27018/portfolio_local',
  'mongodb://localhost:27018,localhost:27019/portfolio_local',
  'mongodb://localhost/portfolio',
  'mongodb://localhost/local_portfolio',
  'mongodb://localhost/portfolio_local_backup',
  'mongodb://localhost/portfolio%5flocal',
  'mongodb://localhost/portfolio_local\n',
  'mongodb://localhost:65536/portfolio_local',
  'mongodb://0.0.0.0/portfolio_local',
  'mongodb://127.0.0.2/portfolio_local',
  'mongodb://192.168.0.2/portfolio_local',
  'mongodb://loca%6chost/portfolio_local',
  'mongodb://localhost.exemplo.test/portfolio_local',
  'mongodb://localhost@remoto.exemplo.test/portfolio_local',
  'mongodb://[::ffff:127.0.0.1]/portfolio_local',
  'mongodb://localhost/portfolio_local?proxyHost=remoto',
  'mongodb://localhost/portfolio_local?directConnection=false',
  'mongodb://localhost/portfolio_local?directConnection=true&directConnection=true',
])('rejeita destino fora da configuração local: %s', (uri) => {
  expect(() => localDatabaseUrl(uri)).toThrow();
});

test('o seed barra um destino remoto antes de preparar os dados ou carregar o Prisma', async () => {
  const remote = 'mongodb://remoto.exemplo.test/portfolio_local';
  await expect(prepareSeed(remote, {}, 'cheio')).rejects.toThrow(
    'DATABASE_URL'
  );
  await expect(
    writeSeed(remote, {} as Awaited<ReturnType<typeof prepareSeed>>)
  ).rejects.toThrow('DATABASE_URL');
});
