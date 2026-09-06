#!/usr/bin/env node
/**
 * Emits dist/tokens.css from src/tokens.json.
 *
 * Walks the token tree and writes one custom property per string leaf, named
 * --ais-<dash-separated-path>. Keys beginning with $ are documentation and are
 * skipped, which is what lets the source file explain itself without polluting
 * the output.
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

/** @returns {Array<[string, string]>} flattened [cssVarName, value] pairs */
function flatten(node, path = []) {
  const out = [];
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('$')) continue;
    const next = [...path, kebab(key)];
    if (typeof value === 'string') out.push([`--ais-${next.join('-')}`, value]);
    else if (value && typeof value === 'object') out.push(...flatten(value, next));
  }
  return out;
}

const vars = flatten(tokens);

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
lines[lines.length - 1] = '}';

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

console.log(`  tokens.css  ${vars.length} custom properties, ${groups.size} groups`);
