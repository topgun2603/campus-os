#!/usr/bin/env node
/**
 * Emits dist/tokens.css from src/tokens.json.
 *
 * Walks the token tree and writes one custom property per string leaf, named
 * --ais-<dash-separated-path>. Keys beginning with $ are documentation and are
 * skipped, which is what lets the source file explain itself without polluting
 * the output.
 *
 * The `dark` branch is not a token group. It mirrors the light tree and is
 * emitted twice, as overrides, under the two selectors a theme needs:
 *
 *   :root                                          the light theme, always
 *   @media (prefers-color-scheme: dark)
 *     :root:not([data-theme="light"])              the reader's OS said dark
 *   :root[data-theme="dark"]                       the reader said dark
 *
 * Three selectors rather than two because there are three states, not two:
 * light, dark, and "follow the system" - which is the default, and is the one
 * with no attribute on the element at all. The :not() is what lets an
 * explicit light choice beat an OS set to dark; without it the media query
 * wins on specificity grounds and the toggle appears broken in exactly one
 * configuration.
 *
 * Composite type styles additionally get a .ais-type-* utility class, because a
 * type style is four values that must travel together and a component that
 * picks three of them is a bug.
 *
 * A Dart emitter for the Flutter ThemeExtension lands in S3-MOB-01 and reads
 * the same file. Do not add a second source of truth for it.
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PKG = join(dirname(fileURLToPath(import.meta.url)), '..');
const tokens = JSON.parse(readFileSync(join(PKG, 'src', 'tokens.json'), 'utf8'));

const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

/**
 * Not a token group, and skipped when flattening the light theme - otherwise
 * it would emit --ais-dark-color-surface-ink, which is a name nothing uses.
 */
const THEME_KEY = 'dark';

/** @returns {Array<[string, string]>} flattened [cssVarName, value] pairs */
function flatten(node, path = []) {
  const out = [];
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('$')) continue;
    if (path.length === 0 && key === THEME_KEY) continue;
    const next = [...path, kebab(key)];
    if (typeof value === 'string') out.push([`--ais-${next.join('-')}`, value]);
    else if (value && typeof value === 'object') out.push(...flatten(value, next));
  }
  return out;
}

const vars = flatten(tokens);

/*
 * The dark overrides, flattened from the same paths so the names collide with
 * the light ones on purpose - that collision is how a theme works.
 *
 * Checked rather than trusted: a typo in the dark tree would otherwise emit a
 * custom property nothing reads, and the only symptom would be one colour
 * quietly not changing.
 */
const darkVars = tokens[THEME_KEY] ? flatten(tokens[THEME_KEY]) : [];
const known = new Set(vars.map(([name]) => name));
const orphans = darkVars.filter(([name]) => !known.has(name));
if (orphans.length) {
  console.error(`\n  The dark theme overrides properties the light theme never declares:\n`);
  for (const [name] of orphans) console.error(`    ${name}`);
  console.error(`\n  Check the path in tokens.json's "dark" branch against the light tree.\n`);
  process.exit(1);
}

// Grouped output, so the generated file is readable when someone inspects it
// in devtools rather than a single undifferentiated wall.
const groups = new Map();
for (const [name, value] of vars) {
  // '--ais-color-surface-ink' splits to ['', '', 'vd', 'color', ...] - the
  // group is index 3, after the two empty leading segments and the prefix.
  const group = name.split('-')[3] ?? 'misc';
  if (!groups.has(group)) groups.set(group, []);
  groups.get(group).push([name, value]);
}

const pad = Math.max(...vars.map(([n]) => n.length));

const lines = [
  '/* Generated from src/tokens.json by scripts/build-css.mjs. Do not edit. */',
  '/* Run: pnpm --filter @ai-school/tokens build */',
  '',
  ':root {',
];

for (const [group, entries] of groups) {
  lines.push(`  /* ${group} */`);
  for (const [name, value] of entries) lines.push(`  ${name.padEnd(pad)}: ${value};`);
  lines.push('');
}

/*
 * Tells the browser which way round this document is, so the things CSS does
 * not own follow it: scrollbars, form controls, the canvas behind a rubber-
 * band scroll. Without it a dark page keeps a white scrollbar down the side.
 */
lines.push('  color-scheme: light;');
lines.push('}');

if (darkVars.length) {
  const darkPad = Math.max(...darkVars.map(([n]) => n.length));
  const block = (indent) => [
    ...darkVars.map(([name, value]) => `${indent}${name.padEnd(darkPad)}: ${value};`),
    `${indent}color-scheme: dark;`,
  ];

  lines.push('');
  lines.push('/*');
  lines.push(' * The dark theme, twice.');
  lines.push(' *');
  lines.push(' * Once for a reader whose system asks for it and who has expressed no');
  lines.push(' * preference of their own, and once for a reader who chose it here. The');
  lines.push(' * :not([data-theme="light"]) on the first is what lets an explicit light');
  lines.push(' * choice win against an operating system set to dark.');
  lines.push(' */');
  lines.push('@media (prefers-color-scheme: dark) {');
  lines.push('  :root:not([data-theme="light"]) {');
  lines.push(...block('    '));
  lines.push('  }');
  lines.push('}');
  lines.push('');
  lines.push(':root[data-theme="dark"] {');
  lines.push(...block('  '));
  lines.push('}');
}

// Type utilities - the four values of a type style always travel together.
lines.push('');
lines.push('/* Type styles. Use these rather than assembling size and weight by hand. */');
for (const name of Object.keys(tokens.type)) {
  if (name.startsWith('$')) continue;
  const p = `--ais-type-${kebab(name)}`;
  lines.push(`.ais-type-${kebab(name)} {`);
  lines.push(`  font-size: var(${p}-size);`);
  lines.push(`  font-weight: var(${p}-weight);`);
  lines.push(`  line-height: var(${p}-leading);`);
  lines.push(`  letter-spacing: var(${p}-tracking);`);
  lines.push(`  font-family: var(--ais-font-${name === 'sectionLabel' ? 'mono' : 'sans'});`);
  if (name === 'sectionLabel') {
    // The design system's own sample is "TRANSPORT · LIVE" and the prototype
    // applies it. Without this, 0.08em of tracking on 10px sentence-case mono
    // reads as small body copy rather than as a label - which is how the nav
    // rail ended up with a pillar that looked exactly like the links under it.
    lines.push('  text-transform: uppercase;');
  }
  lines.push('}');
}
lines.push('');

mkdirSync(join(PKG, 'dist'), { recursive: true });
writeFileSync(join(PKG, 'dist', 'tokens.css'), lines.join('\n'));

console.log(
  `  tokens.css  ${vars.length} custom properties, ${groups.size} groups` +
    (darkVars.length ? `, ${darkVars.length} overridden in dark` : ''),
);
