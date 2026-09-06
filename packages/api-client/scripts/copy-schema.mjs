import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Put the generated contract types where consumers can find them.
 *
 * `src/schema.d.ts` is a declaration file, and tsc does not emit declaration
 * files into outDir - it only emits declarations *for* .ts inputs. So
 * `dist/index.d.ts` said `from './schema.js'` and pointed at nothing, every
 * consumer resolved `paths` and `components` to an error type, and
 * skipLibCheck hid it from tsc. The console was the first package to import
 * these types, and type-aware lint was what finally said so.
 *
 * A copy rather than a rename of the source: the generator writes to src, and
 * `pnpm typecheck` compiles from there without building.
 */
const here = dirname(fileURLToPath(import.meta.url));
const from = join(here, '..', 'src', 'schema.d.ts');
const to = join(here, '..', 'dist', 'schema.d.ts');

mkdirSync(dirname(to), { recursive: true });
copyFileSync(from, to);
process.stdout.write('  schema.d.ts -> dist\n');
