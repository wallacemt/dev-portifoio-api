import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { mock } from 'bun:test';

// Este preload só é usado pelo local:dev.
const load = createRequire(__filename);
const generated = resolve(
  __dirname,
  '../../node_modules/.portfolio-local/client/index.js'
);
mock.module('@prisma/client', () => load(generated));
