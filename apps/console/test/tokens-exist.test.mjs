import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Every `--cos-*` this console names must be a custom property that exists.
 *
 * Written because a whole screen's highlighting was invisible and nothing
 * failed. The academic settings panel asked for `--cos-color-accent-selected-bg`,
 * which was never generated - the accent palettes emit `--cos-pill-selected-bg`
 * - and CSS answers a missing custom property with silence. The selected class
 * simply had no background, the tabs had no fill, and the build, the typecheck
 * and 361 tests were all perfectly happy.
 *
 * That is the shape of the problem worth a test: a typo in a token name is not
 * a crash, it is a screen that quietly looks wrong, and it is exactly the kind
 * of thing nobody sees in a diff. The design system's whole claim - that a
 * colour used here is a colour the Flutter apps will have, because both
 * generate from tokens.json - only holds if the names agree.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');
const TOKENS = join(HERE, '..', '..', '..', 'packages', 'tokens', 'dist', 'tokens.css');

/** Every file under src, so a new folder is covered without being listed. */
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (/\.(tsx?|css)$/.test(entry)) out.push(path);
  }
  return out;
}

test('every --ais token the console names is one that exists', () => {
  const generated = readFileSync(TOKENS, 'utf8');

  /*
   * Declared anywhere counts as existing.
   *
   * A property declared only inside `[data-accent="teal"]` or a dark-mode
   * block is still a real name - it is set when that block applies, and the
   * default is set elsewhere. What this is looking for is a name that is never
   * declared at all, which is always a typo or a token that was renamed.
   */
  const declared = new Set(
    [...generated.matchAll(/(--cos-[a-z0-9-]+)\s*:/g)].map((m) => m[1]),
  );

  // theme.css and styles.css define some of their own on top of the generated
  // set; a screen naming one of those is naming something real too.
  for (const local of ['theme.css', 'styles.css']) {
    const text = readFileSync(join(SRC, local), 'utf8');
    for (const m of text.matchAll(/(--cos-[a-z0-9-]+)\s*:/g)) declared.add(m[1]);
  }

  const missing = new Map();
  for (const file of walk(SRC)) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/var\((--cos-[a-z0-9-]+)/g)) {
      const name = m[1];
      if (declared.has(name)) continue;
      const where = missing.get(name) ?? new Set();
      where.add(file.slice(SRC.length + 1).replaceAll('\\', '/'));
      missing.set(name, where);
    }
  }

  assert.deepEqual(
    [...missing].map(([name, where]) => `${name} (${[...where].join(', ')})`),
    [],
    'these token names are used but never declared - CSS answers them with silence',
  );
});

test('the accent palettes all define the same properties', () => {
  /*
   * A palette that sets one fewer property than the others is a theme that
   * half-applies: pick teal and the selected pill stays indigo, because the
   * name teal forgot to set is still holding indigo's value from :root.
   */
  const generated = readFileSync(TOKENS, 'utf8');
  const blocks = [...generated.matchAll(/\[data-accent="([a-z]+)"\]\s*\{([^}]*)\}/g)];
  assert.ok(blocks.length > 0, 'the accent palettes should be generated at all');

  const shape = new Map();
  for (const [, name, body] of blocks) {
    const props = [...body.matchAll(/(--cos-[a-z0-9-]+)\s*:/g)].map((m) => m[1]).sort();
    const key = props.join(',');
    (shape.get(key) ?? shape.set(key, []).get(key)).push(name);
  }

  assert.equal(
    shape.size,
    1,
    `accent palettes disagree about what they set: ${[...shape.values()].map((n) => n.join('/')).join(' vs ')}`,
  );
});
