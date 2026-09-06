import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = join(dirname(fileURLToPath(import.meta.url)), '..');
const tokens = JSON.parse(readFileSync(join(PKG, 'src', 'tokens.json'), 'utf8'));
const css = readFileSync(join(PKG, 'dist', 'tokens.css'), 'utf8');

const HEX = /^#[0-9A-F]{6}$/;
const RGBA = /^rgba\(\d+, \d+, \d+, [\d.]+\)$/;

function leaves(node, path = []) {
  const out = [];
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith('$')) continue;
    if (typeof v === 'string') out.push([[...path, k].join('.'), v]);
    else if (v && typeof v === 'object') out.push(...leaves(v, [...path, k]));
  }
  return out;
}

test('documentation keys never reach the generated CSS', () => {
  assert.equal(css.includes('--ais-$'), false);
  assert.equal(css.includes('Marks what is not an ordinary record'), false);
});

test('every custom property is declared exactly once', () => {
  // The generator pads names for alignment, so allow whitespace before the colon.
  const names = [...css.matchAll(/^\s+(--ais-[a-z0-9-]+)\s*:/gm)].map((m) => m[1]);
  const dupes = names.filter((n, i) => names.indexOf(n) !== i);
  assert.deepEqual(dupes, [], `duplicate custom properties: ${dupes.join(', ')}`);
  assert.ok(names.length > 60, `expected a full token set, got ${names.length}`);
});

test('every colour is uppercase hex or spaced rgba', () => {
  for (const [path, value] of leaves(tokens.color)) {
    assert.ok(HEX.test(value) || RGBA.test(value), `color.${path} = "${value}" is malformed`);
  }
});

test('module and pill tints each carry a bg and an ink', () => {
  for (const group of ['module', 'pill', 'state']) {
    for (const [name, pair] of Object.entries(tokens[group])) {
      if (name.startsWith('$')) continue;
      assert.ok(pair.bg, `${group}.${name} has no bg`);
      assert.ok(pair.ink, `${group}.${name} has no ink`);
    }
  }
});

test('the five screen states are all present, and there are only five', () => {
  // Every screen ships all five, so a sixth is a screen state nobody has
  // designed and a missing one is a screen that will improvise.
  assert.deepEqual(Object.keys(tokens.state).filter((k) => !k.startsWith('$')), [
    'loading',
    'empty',
    'offline',
    'error',
    'noPermission',
  ]);
  // Each carries its rule from the design system, so the reason survives
  // alongside the colour.
  for (const name of Object.keys(tokens.state).filter((k) => !k.startsWith('$'))) {
    assert.ok(tokens.state[`$${name}`], `state.${name} has no rule written down`);
  }
});

test('a section label is upper case, wherever it is used', () => {
  // The design system's own sample is "TRANSPORT · LIVE". Without the
  // transform, 0.08em of tracking on 10px sentence-case mono reads as small
  // body copy rather than as a label - which is how the nav rail ended up with
  // a pillar indistinguishable from the links beneath it.
  assert.match(css, /\.ais-type-section-label \{[^}]*text-transform: uppercase/s);
});

test('a section label is the only type style in mono', () => {
  // "Mono is never used for body copy, only for ids, codes, timestamps and
  // section labels."
  const monoStyles = [...css.matchAll(/\.ais-type-([a-z-]+) \{[^}]*font-mono/gs)].map((m) => m[1]);
  assert.deepEqual(monoStyles, ['section-label']);
});

test('every type style carries all four values', () => {
  for (const [name, style] of Object.entries(tokens.type)) {
    if (name.startsWith('$')) continue;
    for (const part of ['size', 'weight', 'leading', 'tracking']) {
      assert.ok(style[part] !== undefined, `type.${name} is missing ${part}`);
    }
    assert.match(css, /\.ais-type-/, 'type utility classes are missing');
  }
});

test('the palette has not silently grown', () => {
  // The design system says: two surfaces, one action colour, one accent, four
  // module tints, a fixed semantic set - "Nothing else." A new colour is a
  // design decision, so it should fail here and be argued for, not slip in.
  assert.equal(Object.keys(tokens.color.surface).filter((k) => !k.startsWith('$')).length, 3);
  assert.equal(Object.keys(tokens.module).filter((k) => !k.startsWith('$')).length, 4);
  assert.equal(Object.keys(tokens.color.semantic).filter((k) => !k.startsWith('$')).length, 4);
});

test('radius never exceeds 22px outside the phone frame', () => {
  for (const [name, value] of Object.entries(tokens.radius)) {
    if (name.startsWith('$') || name === 'phone') continue;
    assert.ok(parseInt(value, 10) <= 22, `radius.${name} = ${value} breaks the 22px ceiling`);
  }
});
