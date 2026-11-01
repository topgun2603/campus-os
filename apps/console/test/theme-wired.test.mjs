import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The design system is connected to the application.
 *
 * This exists because it once was not, and nothing noticed for a day.
 * S1-WEB-25 shipped eleven components under src/ui and a theme.css that gives
 * Tailwind its utility names by pointing each at a design token - and then no
 * file imported the stylesheet. Tailwind therefore generated none of those
 * classes, every component rendered with no colour and no radius, and there
 * was no error anywhere, because a class that was never generated is a class
 * the browser silently ignores.
 *
 * It surfaced only when the next item moved the token values, watched them
 * reach the Flutter apps through tokens.json, and watched nothing happen on
 * screen.
 *
 * A screenshot proves it today. This proves it on every future commit.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');

const read = (p) => readFileSync(p, 'utf8');

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(p)) out.push(p);
  }
  return out;
}

test('the entry point imports theme.css', () => {
  /*
   * Asserted against the import statement rather than against the string
   * appearing anywhere, because the string appeared in two comments the whole
   * time it was broken - which is precisely why reading the source for
   * "theme.css" was not enough to notice.
   */
  const main = read(join(SRC, 'main.tsx'));
  assert.match(
    main,
    /^import\s+['"]\.\/theme\.css['"];$/m,
    'main.tsx must import ./theme.css, or Tailwind has no token-backed utilities',
  );
});

test('theme.css still carries the block that names the utilities', () => {
  /*
   * The import is half of it. A theme.css that no longer declares the names
   * would leave the import in place and the classes ungenerated - the same
   * silence, one file further along.
   */
  const theme = read(join(SRC, 'theme.css'));
  assert.match(theme, /@theme/, 'theme.css must declare an @theme block');

  for (const name of ['--color-card', '--color-foreground', '--radius-card']) {
    assert.ok(
      theme.includes(name),
      `theme.css must map ${name}; src/ui writes the utility that needs it`,
    );
  }
});

test('every colour utility src/ui writes is one theme.css declares', () => {
  /*
   * The failure this catches is a component reaching for bg-surface when the
   * theme declares --color-card. Tailwind emits nothing for the unknown name
   * and the element renders transparent - which on a white page looks like it
   * worked.
   */
  const theme = read(join(SRC, 'theme.css'));

  /*
   * Both namespaces, because `text-` serves two in Tailwind.
   *
   * `text-foreground` is a colour and resolves through --color-foreground;
   * `text-body` is a font size and resolves through --text-body. Collecting
   * only the colours reports every type utility S1-WEB-28 added as missing,
   * which is what this test did on its first run.
   */
  const colours = new Set([...theme.matchAll(/--color-([a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  const sizes = new Set([...theme.matchAll(/--text-([a-z0-9-]+)\s*:/g)].map((m) => m[1]));

  // Tailwind's own always-available colour words, which need no declaration.
  const builtIn = new Set(['transparent', 'current', 'inherit', 'white', 'black']);

  /*
   * Tailwind utilities in these namespaces that take a side, a width or a
   * style rather than a colour. `border-b` is a width, `ring-offset-2` a
   * length, `text-sm` a size. None wants a --color- entry.
   */
  const notAColour = new RegExp(
    '^(?:b|t|l|r|x|y|s|e|collapse|separate|solid|dashed|dotted|double|none|hidden' +
      '|offset-.*|[0-9].*|xs|sm|md|lg|xl|left|right|center|justify|start|end' +
      '|wrap|nowrap|balance|pretty|clip|ellipsis|inset)$',
  );

  const missing = new Map();
  for (const file of walk(join(SRC, 'ui'))) {
    /*
     * Arbitrary values are stripped first. `text-[var(--ais-color-text-faint)]`
     * names its own value and needs no theme entry - and scanning the raw text
     * would find "text-faint" inside the custom property and report a utility
     * nobody wrote. tokens-exist.test.mjs is what guards those names.
     */
    const source = read(file).replace(/\[[^\]]*\]/g, '');
    for (const m of source.matchAll(/\b(bg|text|border|ring|fill)-([a-z][a-z0-9-]*)\b/g)) {
      const [, namespace, name] = m;
      /*
       * Only `text-` may resolve through a size. `bg-body` must not pass just
       * because `body` happens to name a font size - that is the mistake this
       * test exists to catch, and a set that pooled both namespaces would wave
       * it through.
       */
      const resolves = colours.has(name) || (namespace === 'text' && sizes.has(name));
      if (resolves || builtIn.has(name) || notAColour.test(name)) continue;
      (missing.get(name) ?? missing.set(name, new Set()).get(name)).add(
        file.slice(SRC.length + 1).replaceAll('\\', '/'),
      );
    }
  }

  assert.deepEqual(
    [...missing].map(([n, where]) => `${n} (${[...where].join(', ')})`),
    [],
    'these colour utilities are written but never declared - Tailwind emits nothing for them',
  );
});
