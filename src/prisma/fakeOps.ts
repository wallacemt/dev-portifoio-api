import { serve } from 'bun';

const healthy = { state: 'running', status: 'Up 2 hours (healthy)' } as const;
const exited = { state: 'exited', status: 'Exited (1) 3 hours ago' } as const;

// As primeiras stacks são ligadas, na ordem, aos primeiros projetos do seed;
// as que têm `unassigned` ficam sem projeto. `expected` são os containers que o
// projeto exige: um deles parado ou ausente deixa o projeto fora do ar.
export const opsStacks = [
  // no ar
  { name: 'atelie-local', containers: [{ service: 'api', ...healthy }] },
  // instável: tudo rodando, mas com alerta ativo
  { name: 'radar-local', containers: [{ service: 'api', ...healthy }] },
  // fora do ar
  {
    name: 'arquivo-local',
    containers: [
      { service: 'api', ...exited },
      { service: 'banco', ...exited },
    ],
  },
  // instável: um container parado entre vários
  {
    name: 'mapa-local',
    containers: [
      { service: 'api', ...healthy },
      { service: 'importador', ...exited },
      { service: 'cache', ...healthy },
    ],
  },
  // container esperado ausente
  {
    name: 'feira-local',
    expected: ['api', 'worker'],
    containers: [{ service: 'api', ...healthy }],
  },
  {
    name: 'caderno-local',
    containers: [
      { service: 'api', ...healthy },
      { service: 'web', ...healthy },
    ],
  },
  {
    name: 'tarefas-local',
    unassigned: true,
    containers: [{ service: 'api', ...healthy }],
  },
  {
    name: 'backup-local',
    unassigned: true,
    containers: [
      {
        service: 'agendador',
        state: 'restarting',
        status: 'Restarting (1) 20 seconds ago',
      },
    ],
  },
] as const;

const opsAlerts = [
  {
    alertname: 'Tempo de resposta alto',
    stack: 'radar-local',
    severity: 'warning',
  },
  {
    alertname: 'Cópia de segurança atrasada',
    stack: 'backup-local',
    severity: 'critical',
  },
];

export function fakeOpsResponse(request: Request, now = Date.now()): Response {
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  const { pathname, searchParams } = new URL(request.url);
  if (pathname === '/api/stacks') {
    return Response.json(
      opsStacks.map(({ name }) => ({ Name: name, EndpointId: 1 }))
    );
  }
  if (
    pathname === '/api/endpoints/1/docker/containers/json' &&
    searchParams.get('all') === '1'
  ) {
    return Response.json(
      opsStacks.flatMap(({ name, containers }) =>
        containers.map(({ service, state, status }) => ({
          Names: [`/${name}-${service}`],
          State: state,
          Status: status,
          Labels: { 'com.docker.compose.project': name },
        }))
      )
    );
  }
  if (pathname === '/api/v2/alerts' && searchParams.get('active') === 'true') {
    return Response.json(
      opsAlerts.map((labels) => ({
        labels,
        startsAt: new Date(now - 15 * 60_000).toISOString(),
        status: { state: 'active' },
      }))
    );
  }
  return new Response(null, { status: 404 });
}

if (process.argv[1] === __filename) {
  const server = serve({
    hostname: '127.0.0.1',
    port: 9098,
    fetch: (request) => fakeOpsResponse(request),
  });
  process.stdout.write(`Operações de exemplo em ${server.url}\n`);
}
