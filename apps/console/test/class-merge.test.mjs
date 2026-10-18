import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * A colour and a size on one element, both kept.
 *
 * cn() wraps tailwind-merge, which removes a class when a later one
 * conflicts with it. Out of the box it filed our type sizes - text-body and
 * the rest, which come from theme.css rather than Tailwind's defaults - under
 * text colour, so `text-primary-foreground text-body` kept only the size.
 * Every primary button from src/ui lost its label colour.
 *
 * These tests pin the behaviour, and the last one pins the list itself to
 * theme.css so a new type step cannot reintroduce the bug unnoticed.
 */
const { cn, TYPE_STEPS } = await import('../dist-test/lib/cn.js');

const HERE = dirname(fileURLToPath(import.meta.url));
const THEME = join(HERE, '..', 'src', 'theme.css');

test('a button keeps its label colour beside its type size', () => {
  // The exact pair that broke every primary button.
  const out = cn('text-primary-foreground', 'text-body');
  assert.match(out, /\btext-primary-foreground\b/, 'the colour survives');
  assert.match(out, /\btext-body\b/, 'and so does the size');
});

test('every type step coexists with a colour', () => {
  for (const step of TYPE_STEPS) {
    const out = cn('text-foreground', `text-${step}`);
    assert.match(out, /\btext-foreground\b/, `text-${step} must not swallow the colour`);
    assert.match(out, new RegExp(`\\btext-${step}\\b`), `text-${step} must survive`);
  }
});

test('two sizes still resolve to the last one', () => {
  /*
   * The fix must not break what tailwind-merge is for. A component's base
   * size overridden by a caller's should leave only the caller's - otherwise
   * both apply and the winner depends on emit order.
   */
  const out = cn('text-body', 'text-meta');
  assert.doesNotMatch(out, /\btext-body\b/, 'the earlier size is removed');
  assert.match(out, /\btext-meta\b/, 'the later size wins');
});

test('two colours still resolve to the last one', () => {
  const out = cn('text-foreground', 'text-primary-foreground');
  assert.doesNotMatch(out, /\btext-foreground\b/);
  assert.match(out, /\btext-primary-foreground\b/);
});

test('cn() knows every type step theme.css declares', () => {
  /*
   * The regression this guards. Add --text-caption to theme.css without
   * adding 'caption' to TYPE_STEPS and every element carrying text-caption
   * starts dropping its colour again - with no error, because a dropped
   * class is just a class that is not there.
   */
  const declared = [...readFileSync(THEME, 'utf8').matchAll(/^\s*--text-([a-z-]+)\s*:/gm)]
    .map((m) => m[1])
    .filter((name) => !name.endsWith('--line-height') && !name.includes('--'));

  const known = new Set(TYPE_STEPS);
  const missing = declared.filter((name) => !known.has(name));

  assert.deepEqual(
    missing,
    [],
    'theme.css declares these type steps but cn() does not know them - add them to TYPE_STEPS',
  );
});
