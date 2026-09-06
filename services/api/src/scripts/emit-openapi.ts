import 'reflect-metadata';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createApp } from '../app.factory';
import { buildOpenApiDocument } from '../openapi';

/**
 * Writes contracts/openapi.json from the running application's metadata.
 *
 * The contract is committed and CI regenerates it to check for drift, so this
 * output must be byte-stable: the same code always produces the same file.
 * That is why the document is serialised with sorted keys - Nest's own key
 * order is insertion order, which shifts when a decorator moves.
 */
const OUT = resolve(__dirname, '../../../../contracts/openapi.json');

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

async function emit(): Promise<void> {
  const app = await createApp();
  const document = buildOpenApiDocument(app);
  await app.close();

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(sortKeys(document), null, 2)}\n`);

  const paths = Object.keys(document.paths).length;
  console.log(`  openapi.json  ${paths} path${paths === 1 ? '' : 's'}`);
}

void emit();
