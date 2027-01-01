import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { file, spawn, write } from 'bun';
import { parse } from 'dotenv';
import { localDatabaseUrl } from './localDatabase';
import { parseScenario } from './localFixtures';

const root = resolve(__dirname, '../..');
// O Prisma registra os caminhos de dotenv no cliente gerado. Gere em um
// diretório com seu próprio package.json e sem arquivos dotenv.
const prismaDir = resolve(root, 'node_modules/.portfolio-local');
const localEnvFile = resolve(root, '.env.local');
const osVariables = [
  'PATH',
  'SystemRoot',
  'ComSpec',
  'PATHEXT',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'TMP',
  'TEMP',
  'TMPDIR',
];

async function run(args: string[]) {
  const [command, ...flags] = args;
  if (command !== 'seed' && flags.length)
    throw new Error('Este comando local não aceita argumentos.');
  const localFile = file(localEnvFile);
  if (!(await localFile.exists()))
    throw new Error('Copie .env.local.example para .env.local.');
  const localEnv = parse(await localFile.text());
  const osEnv = Object.fromEntries(
    osVariables.map((key) => [key, process.env[key]])
  );
  const runtimeEnv = { ...osEnv, ...localEnv };

  async function execute(cmd: string[], env = runtimeEnv, cwd = root) {
    const child = spawn(cmd, {
      cwd,
      env,
      stdin: 'inherit',
      stdout: 'inherit',
      stderr: 'inherit',
    });
    const code = await child.exited;
    if (code !== 0)
      throw new Error(`Processo local encerrado com código ${code}.`);
  }

  if (command === 'up' || command === 'down') {
    const socket =
      process.platform === 'win32'
        ? 'npipe:////./pipe/docker_engine'
        : 'unix:///var/run/docker.sock';
    const compose = [
      'docker',
      '--host',
      socket,
      'compose',
      '--env-file',
      localEnvFile,
      '-f',
      'docker-compose.local.yml',
    ];
    await execute(
      [...compose, ...(command === 'up' ? ['up', '-d', '--wait'] : ['down'])],
      osEnv
    );
    return;
  }

  const bun = [process.execPath, '--no-env-file'];
  if (command === 'ops') {
    await execute([...bun, 'src/prisma/fakeOps.ts']);
    return;
  }
  if (command !== 'db' && command !== 'seed' && command !== 'dev')
    throw new Error('Comando local inválido.');
  runtimeEnv.DATABASE_URL = localDatabaseUrl(localEnv.DATABASE_URL);
  const scenario = parseScenario(flags);
  if (command === 'seed') {
    // Prepara as credenciais e os dados antes de recriar o banco.
    const { prepareSeed, writeSeed } = await import('./seedLocal');
    const data = await prepareSeed(runtimeEnv.DATABASE_URL, localEnv, scenario);
    await preparePrisma();
    await prisma('generate');
    await prisma('db', 'push', '--force-reset', '--skip-generate');
    await writeSeed(runtimeEnv.DATABASE_URL, data);
    return;
  }
  await preparePrisma();
  if (command === 'db') {
    await prisma('db', 'push', '--skip-generate');
    return;
  }
  await prisma('generate');
  await execute([
    ...bun,
    '--preload',
    './src/prisma/localClient.ts',
    '--watch',
    'src/app.ts',
  ]);

  async function preparePrisma() {
    await mkdir(prismaDir, { recursive: true });
    const schema = await file(resolve(root, 'prisma/schema.prisma')).text();
    await write(
      resolve(prismaDir, 'package.json'),
      '{"name":"portfolio-local","private":true}'
    );
    await write(
      resolve(prismaDir, 'schema.prisma'),
      schema.replace(
        'provider = "prisma-client-js"',
        'provider = "prisma-client-js"\n  output   = "./client"'
      )
    );
  }

  async function prisma(...operation: string[]) {
    await execute(
      [
        ...bun,
        resolve(root, 'node_modules/prisma/build/index.js'),
        ...operation,
        '--schema',
        'schema.prisma',
        '--config',
        resolve(root, 'src/prisma/localPrismaConfig.ts'),
      ],
      {
        ...runtimeEnv,
        PRISMA_GENERATE_SKIP_AUTOINSTALL: 'true',
        CHECKPOINT_DISABLE: '1',
      },
      prismaDir
    );
  }
}

run(process.argv.slice(2)).catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : 'Falha no comando local.'}\n`
  );
  process.exitCode = 1;
});
