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
 * The same was true, in one way or another, of every other scale theme.css
 * adds - radius, shadow, tracking, easing (S1-WEB-36). These tests pin the
 * behaviour per scale, and the last two pin THEME_SCALES to theme.css both
 * ways, so a new step cannot reintroduce the bug unnoticed and a removed one
 * cannot linger.
 */
const { cn, TYPE_STEPS, THEME_SCALES } = await import('../dist-test/lib/cn.js');
const { getDefaultConfig } = await import('tailwind-merge');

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

/*
 * The utility each scale is written with. A scale added to THEME_SCALES
 * without a line here fails the next test rather than going untested.
 */
const UTILITY = {
  text: 'text',
  radius: 'rounded',
  shadow: 'shadow',
  tracking: 'tracking',
  ease: 'ease',
  'font-weight': 'font',
};

test('every scale cn() knows has a utility to test it with', () => {
  const untested = Object.keys(THEME_SCALES).filter((scale) => !(scale in UTILITY));
  assert.deepEqual(untested, [], 'add these scales to UTILITY so their merge behaviour is tested');
});

test('within every custom scale, the later class wins', () => {
  /*
   * Every ordered pair, so no step is special. Before S1-WEB-36,
   * `rounded-card rounded-pill` kept both and the corner was whichever rule
   * Tailwind happened to emit last.
   */
  for (const [scale, names] of Object.entries(THEME_SCALES)) {
    const util = UTILITY[scale];
    for (const first of names) {
      for (const second of names) {
        if (first === second) continue;
        const out = cn(`${util}-${first}`, `${util}-${second}`);
        assert.equal(out, `${util}-${second}`, `${util}-${second} after ${util}-${first}`);
      }
    }
  }
});

test('a custom step and a Tailwind step on the same scale still conflict', () => {
  // A caller overriding a component's custom step with a stock one, and back.
  assert.equal(cn('rounded-card', 'rounded-lg'), 'rounded-lg');
  assert.equal(cn('rounded-lg', 'rounded-card'), 'rounded-card');
  assert.equal(cn('shadow-card', 'shadow-none'), 'shadow-none');
  assert.equal(cn('shadow-sm', 'shadow-raised'), 'shadow-raised');
  assert.equal(cn('tracking-label', 'tracking-tight'), 'tracking-tight');
  assert.equal(cn('ease-press', 'ease-in'), 'ease-in');
  assert.equal(cn('text-body', 'text-sm'), 'text-sm');
});

test('a radius replaces a side, and a side does not replace the whole', () => {
  // tailwind-merge's own rule for rounded-*, now applied to our names too.
  assert.equal(cn('rounded-t-card', 'rounded-pill'), 'rounded-pill');
  assert.equal(cn('rounded-pill', 'rounded-t-card'), 'rounded-pill rounded-t-card');
  assert.equal(cn('rounded-tl-chip', 'rounded-tl-inner'), 'rounded-tl-inner');
});

test('a radius does not knock out a colour, a border or a padding', () => {
  for (const name of THEME_SCALES.radius) {
    const out = cn('bg-primary', 'border-border', 'px-4', `rounded-${name}`);
    assert.equal(out, `bg-primary border-border px-4 rounded-${name}`);
  }
});

test('an elevation keeps a shadow colour beside it', () => {
  /*
   * The worst of them. Unknown, shadow-raised was read as a shadow COLOUR,
   * so `shadow-raised shadow-primary` kept only the colour and the element
   * lost its elevation.
   */
  for (const name of THEME_SCALES.shadow) {
    const out = cn(`shadow-${name}`, 'shadow-primary');
    assert.equal(out, `shadow-${name} shadow-primary`, `shadow-${name} must survive a colour`);
  }
  // And two shadow colours still resolve to the last.
  assert.equal(cn('shadow-card', 'shadow-border', 'shadow-primary'), 'shadow-card shadow-primary');
});

test('an elevation does not knock out a ring or a background', () => {
  for (const name of THEME_SCALES.shadow) {
    const out = cn('ring-1', 'ring-border', 'bg-card', `shadow-${name}`);
    assert.equal(out, `ring-1 ring-border bg-card shadow-${name}`);
  }
});

test('a tracking step keeps the type step, the weight and the colour beside it', () => {
  // The pairing theme.css intends: size from text-*, tracking from tracking-*.
  for (const name of THEME_SCALES.tracking) {
    const out = cn(`text-${name}`, 'font-semibold', 'text-foreground', `tracking-${name}`);
    assert.equal(out, `text-${name} font-semibold text-foreground tracking-${name}`);
  }
});

test('an easing keeps the transition and the duration beside it', () => {
  for (const name of THEME_SCALES.ease) {
    const out = cn('transition-colors', 'duration-150', `ease-${name}`);
    assert.equal(out, `transition-colors duration-150 ease-${name}`);
  }
});

/*
 * The custom names theme.css declares, by Tailwind namespace.
 *
 * Only the @theme block, and only plain steps: `--text-body--line-height` is
 * a modifier on a step, not a step. The namespace is the longest of
 * tailwind-merge's own scale names that prefixes the variable, so
 * `--inset-shadow-x` is not mistaken for a shadow and `--font-weight-x` not
 * for a font family.
 */
function declaredScales() {
  const css = readFileSync(THEME, 'utf8');
  const block = css.match(/@theme[^{]*\{([\s\S]*?)\n\}/);
  assert.ok(block, 'theme.css has an @theme block');

  const namespaces = Object.keys(getDefaultConfig().theme).sort((a, b) => b.length - a.length);
  const declared = new Map();
  const unknown = [];
  for (const [, variable] of block[1].matchAll(/^\s*--([a-z0-9-]+)\s*:/gm)) {
    if (variable.includes('--')) continue;
    const ns = namespaces.find((n) => variable.startsWith(`${n}-`));
    if (!ns) {
      unknown.push(`--${variable}`);
      continue;
    }
    if (!declared.has(ns)) declared.set(ns, []);
    declared.get(ns).push(variable.slice(ns.length + 1));
  }
  assert.deepEqual(
    unknown,
    [],
    'theme.css declares variables in a namespace tailwind-merge has no scale for - decide how cn() should treat them',
  );
  return declared;
}

/*
 * A scale on which tailwind-merge already accepts any name - colours, font
 * families. Read from its own validators rather than listed here, so an
 * upgrade that narrows one turns this test red instead of quietly breaking.
 */
function isOpenScale(ns) {
  return getDefaultConfig().theme[ns].some(
    (v) => typeof v === 'function' && v('a-name-no-scale-would-ship'),
  );
}

test('cn() knows every custom step theme.css declares', () => {
  /*
   * The regression this guards. Add --radius-sheet to theme.css without
   * adding 'sheet' to THEME_SCALES.radius and `rounded-sheet rounded-card`
   * keeps both again - with no error, because a class tailwind-merge does not
   * recognise is simply left alone.
   */
  const declared = declaredScales();
  assert.ok(declared.get('radius')?.length, 'the parser found the radius scale - it is reading the theme');

  const missing = [];
  for (const [ns, names] of declared) {
    if (isOpenScale(ns)) continue;
    const known = new Set(THEME_SCALES[ns] ?? []);
    for (const name of names) if (!known.has(name)) missing.push(`--${ns}-${name}`);
  }
  assert.deepEqual(
    missing,
    [],
    'theme.css declares these but cn() does not know them - add them to THEME_SCALES in src/lib/cn.ts',
  );
});

test('cn() knows no step theme.css does not declare', () => {
  // The other direction: a step removed from the theme should leave the list.
  const declared = declaredScales();
  const stale = [];
  for (const [ns, names] of Object.entries(THEME_SCALES)) {
    const there = new Set(declared.get(ns) ?? []);
    for (const name of names) if (!there.has(name)) stale.push(`${ns}: ${name}`);
  }
  assert.deepEqual(stale, [], 'THEME_SCALES names these but theme.css no longer declares them');
});
