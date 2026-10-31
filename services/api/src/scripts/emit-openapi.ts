import 'reflect-metadata';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from '../app.factory';
import { AppModule } from '../app.module';
import { LearnAppModule } from '../learn-app.module';
import { buildOpenApiDocument } from '../openapi';
import type { ApiService } from '../openapi';

/**
 * Writes contracts/openapi.json and contracts/learn-openapi.json from the
 * running applications' metadata.
 *
 * The contract is committed and CI regenerates it to check for drift, so this
 * output must be byte-stable: the same code always produces the same file.
 * That is why the document is serialised with sorted keys - Nest's own key
 * order is insertion order, which shifts when a decorator moves.
 */
const CONTRACTS = resolve(__dirname, '../../../../contracts');

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, sortKeys(v)]),
    );
  }
  return value;
}

/*
 * Two documents, one per service (S4-API-30).
 *
 * openapi.json is the school api built with the LMS routes still on it - the
 * flag pinned off, whatever this shell has set - because it is the document
 * the clients are generated from and must not change with someone's local
 * environment. learn-openapi.json is learn-api's own.
 */
const DOCUMENTS: { service: ApiService; file: string; root: () => Parameters<typeof createApp>[1] }[] = [
  { service: 'api', file: 'openapi.json', root: () => AppModule.register({}) },
  { service: 'learn-api', file: 'learn-openapi.json', root: () => LearnAppModule },
];

async function emit(): Promise<void> {
  mkdirSync(CONTRACTS, { recursive: true });
  for (const { service, file, root } of DOCUMENTS) {
    const app = await createApp(undefined, root());
    const document = buildOpenApiDocument(app, service);
    await app.close();

    writeFileSync(resolve(CONTRACTS, file), `${JSON.stringify(sortKeys(document), null, 2)}\n`);

    const paths = Object.keys(document.paths).length;
    console.log(`  ${file}  ${paths} path${paths === 1 ? '' : 's'}`);
  }
}

void emit();
