import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Every stylesheet under src/ is imported by the entry point.
 *
 * The same failure as theme-wired.test.mjs, one file at a time. Merging main
 * into a branch dropped the imports of students.css, admissions.css and
 * dash.css - main had converted those screens to utilities and no longer
 * needed them, the branch had kept its own versions of the screens and did.
 * Every test passed. The roster's Table/Cards switch rendered as the bare
 * word "TableCards", because a class nobody loaded is a class the browser
 * silently ignores.
 *
 * A stylesheet that is truly dead should be deleted, not left unimported -
 * so this does not allow for one.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (name.endsWith('.css')) out.push(path);
  }
  return out;
}

test('every stylesheet under src is imported by main.tsx', () => {
  const entry = readFileSync(join(SRC, 'main.tsx'), 'utf8');
  const imported = new Set(
    [...entry.matchAll(/^import '\.\/([^']+\.css)';$/gm)].map((m) => m[1]),
  );

  const missing = walk(SRC)
    .map((path) => relative(SRC, path).split(sep).join('/'))
    .filter((path) => !imported.has(path));

  assert.deepEqual(missing, [], `not imported by src/main.tsx: ${missing.join(', ')}`);
});

test('and every stylesheet main.tsx imports exists', () => {
  // The other direction: an import of a deleted file is a build failure in
  // Vite, but only once somebody runs the build.
  const entry = readFileSync(join(SRC, 'main.tsx'), 'utf8');
  for (const [, path] of entry.matchAll(/^import '\.\/([^']+\.css)';$/gm)) {
    assert.ok(statSync(join(SRC, path), { throwIfNoEntry: false }), `${path} does not exist`);
  }
});
