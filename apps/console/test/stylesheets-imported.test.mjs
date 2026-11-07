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

/*
 * And every class the converted screens name is one something draws.
 *
 * The two tests above check stylesheets, not class names, and that is how the
 * register's mark control shipped as the bare words "PresentAbsentLate": the
 * S1-WEB-23 merge brought back `register-toggle` and `register-state`, whose
 * rules S1-WEB-30 had deleted. Every stylesheet was imported; the classes
 * pointed at nothing.
 *
 * So for the screens moved onto the design system, every static
 * class token must be either a utility Tailwind generates from theme.css - it
 * is asked, through its own design system, rather than guessed at with a
 * pattern - or a class some imported stylesheet defines. Only static strings
 * are read: `className="..."`, the string literals inside `cn(...)`, and the
 * class-string constants beside them. A class built at run time is not seen,
 * which is a gap and not a pass.
 */
const SCREENS = [
  'students',
  'admissions',
  'dash',
  'attendance',
  'lms',
  // S4-WEB-28: the legacy screens, off their own stylesheets.
  'fees',
  'finance',
  'certificates',
  'audit',
  'approvals',
  'auth',
];

/** Markers that carry no style of their own and are read by a selector elsewhere. */
const MARKERS = new Set(['group', 'peer']);

function sources(dir) {
  return readdirSync(join(SRC, dir))
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => ({ name: `${dir}/${name}`, text: readFileSync(join(SRC, dir, name), 'utf8') }));
}

/** The text of every `cn(...)` call, parentheses balanced. */
function cnBodies(text) {
  const out = [];
  for (const start of text.matchAll(/\bcn\(/g)) {
    let depth = 0;
    let i = start.index + 2;
    for (; i < text.length; i += 1) {
      if (text[i] === '(') depth += 1;
      else if (text[i] === ')') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    out.push(text.slice(start.index, i));
  }
  return out;
}

/**
 * The string literals in a piece of code that are classes rather than values
 * being compared: `state === 'failed' && 'border-destructive'` holds one class.
 */
function literals(code) {
  return [...code.matchAll(/(===?\s*|!==?\s*)?'([^'\n]*)'/g)].filter((m) => !m[1]).map((m) => m[2]);
}

function classTokens(text) {
  const bodies = cnBodies(text);
  const strings = [
    ...[...text.matchAll(/className="([^"]*)"/g)].map((m) => m[1]),
    // `className={`a${on ? ' a--on' : ''}`}`: the fixed part, and the
    // literals inside the interpolations. The class that started this test
    // was written exactly so.
    ...[...text.matchAll(/className=\{`([^`]*)`\}/g)].flatMap((m) => [
      m[1].replace(/\$\{[^}]*\}/g, ' '),
      ...[...m[1].matchAll(/\$\{([^}]*)\}/g)].flatMap((i) => literals(i[1])),
    ]),
    ...bodies.flatMap(literals),
    // `const PANEL = 'a b ' + 'c d';` - an upper-case constant, where it is
    // used as a class: `className={PANEL}` or inside a `cn(...)`. A storage
    // key in the same shape is not a class list.
    ...[...text.matchAll(/^const ([A-Z_]+) =\s*((?:'[^'\n]*'\s*\+?\s*)+);/gm)]
      .filter(([, name]) => {
        const used = new RegExp(`\\b${name}\\b`);
        return text.includes(`className={${name}}`) || bodies.some((b) => used.test(b));
      })
      .flatMap((m) => literals(m[2])),
  ];
  return [...new Set(strings.flatMap((s) => s.split(/\s+/)).filter(Boolean))];
}

/** Every `.class` a stylesheet the console loads defines. */
function definedClasses() {
  const entry = readFileSync(join(SRC, 'main.tsx'), 'utf8');
  const sheets = [...entry.matchAll(/^import '\.\/([^']+\.css)';$/gm)].map((m) =>
    readFileSync(join(SRC, m[1]), 'utf8'),
  );
  // styles.css imports the tokens, and the tokens define the cos-type-* steps.
  sheets.push(
    readFileSync(join(HERE, '..', '..', '..', 'packages', 'tokens', 'dist', 'tokens.css'), 'utf8'),
  );
  const names = new Set();
  for (const sheet of sheets) {
    for (const m of sheet.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.([a-zA-Z_][\w-]*)/g)) {
      names.add(m[1]);
    }
  }
  return names;
}

test('every class the converted screens name is a utility or a defined class', async () => {
  const tailwind = await import('tailwindcss');
  const twDir = dirname(fileURLToPath(import.meta.resolve('tailwindcss/package.json')));
  const design = await tailwind.__unstable__loadDesignSystem(
    readFileSync(join(SRC, 'theme.css'), 'utf8'),
    {
      base: SRC,
      async loadStylesheet(id) {
        const file = join(twDir, id === 'tailwindcss' ? 'index.css' : id.replace(/^tailwindcss\//, ''));
        return { path: file, base: dirname(file), content: readFileSync(file, 'utf8') };
      },
    },
  );
  const defined = definedClasses();

  const unknown = [];
  for (const dir of SCREENS) {
    for (const { name, text } of sources(dir)) {
      const tokens = classTokens(text).filter((c) => !MARKERS.has(c) && !defined.has(c));
      design.candidatesToCss(tokens).forEach((css, i) => {
        if (!css) unknown.push(`${name}: ${tokens[i]}`);
      });
    }
  }

  assert.deepEqual(unknown, [], `classes nothing draws:\n  ${unknown.join('\n  ')}`);
});
