import { expect, test } from 'bun:test';
import { fakeOpsResponse, opsStacks } from './fakeOps';

test('simula as três leituras da central de operações sem abrir um servidor', async () => {
  const read = (path: string) =>
    fakeOpsResponse(new Request(`http://127.0.0.1:9098${path}`));
  const stacks = await read('/api/stacks').json();
  expect(stacks).toEqual(
    opsStacks.map(({ name }) => ({ Name: name, EndpointId: 1 }))
  );
  const containers = await read(
    '/api/endpoints/1/docker/containers/json?all=1'
  ).json();
  expect(containers.map(({ Status }: { Status: string }) => Status)).toEqual(
    opsStacks.flatMap((stack) => stack.containers.map(({ status }) => status))
  );
  const alerts = await read('/api/v2/alerts?active=true').json();
  expect(alerts).toMatchObject([
    { labels: { stack: 'radar-local', severity: 'warning' } },
    { labels: { stack: 'backup-local', severity: 'critical' } },
  ]);
  expect(read('/outra-rota').status).toBe(404);
});
