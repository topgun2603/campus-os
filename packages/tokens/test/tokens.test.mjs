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

/**
 * The custom properties inside one selector block.
 *
 * Uniqueness is per block rather than per file now that there are themes: the
 * dark blocks redeclare light's names deliberately, and that collision is how
 * a theme works. Declaring the same name twice inside one block is still a
 * mistake, because the second silently wins and the first is a line somebody
 * will later edit with no effect.
 */
function blocks() {
  const found = [];
  const re = /(^|\n)(\s*)([^\n{}]+)\{([^{}]*)\}/g;
  for (const match of css.matchAll(re)) {
    const selector = match[3].trim();
    const names = [...match[4].matchAll(/(--ais-[a-z0-9-]+)\s*:/g)].map((m) => m[1]);
    if (names.length) found.push({ selector, names });
  }
  return found;
}

test('every custom property is declared exactly once within its block', () => {
  const found = blocks();
  assert.ok(found.length >= 3, `expected a light block and two dark ones, got ${found.length}`);

  for (const { selector, names } of found) {
    const dupes = names.filter((n, i) => names.indexOf(n) !== i);
    assert.deepEqual(dupes, [], `${selector} declares twice: ${dupes.join(', ')}`);
  }

  const light = found[0];
  assert.ok(light.names.length > 60, `expected a full token set, got ${light.names.length}`);
});

test('the dark theme overrides nothing the light theme does not declare', () => {
  // The generator refuses to emit an orphan, so this is the belt to that
  // brace: a mistyped path in the dark tree would otherwise produce a custom
  // property nothing reads, and the only symptom would be one colour quietly
  // not changing.
  const [light, ...dark] = blocks();
  const declared = new Set(light.names);

  for (const block of dark) {
    for (const name of block.names) {
      assert.ok(declared.has(name), `${block.selector} sets ${name}, which nothing declares`);
    }
  }
});

test('there are three theme states, not two', () => {
  /*
   * Light, dark, and "follow the system" - the last being the default, with
   * no attribute on the element at all.
   *
   * The :not([data-theme="light"]) is the one that is easy to leave out and
   * hard to notice: without it, a reader whose operating system is dark and
   * who explicitly chose light gets dark anyway, because the media query and
   * the bare :root have equal specificity and the media query comes later.
   * That is one configuration out of six, which is exactly the kind nobody
   * tests by hand.
   */
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\)/);
  assert.match(css, /:root\[data-theme="dark"\]/);
});

test('each theme says which one it is, so the browser can follow', () => {
  // Scrollbars, form controls and the canvas behind a rubber-band scroll are
  // not ours to paint. Without color-scheme a dark page keeps a white
  // scrollbar down the side of it.
  assert.equal([...css.matchAll(/color-scheme: light;/g)].length, 1);
  assert.equal([...css.matchAll(/color-scheme: dark;/g)].length, 2);
});

test('the ink surface is a colour, not a black', () => {
  /*
   * Reported twice while building this, which is why it is a test and not a
   * comment.
   *
   * surface.ink was #0F1218, then #171C31, and both still read as black on
   * screen - the second one has indigo in it arithmetically, but below about
   * 3% relative luminance the eye cannot find a hue at all. A tint you have
   * to be told about is not a tint.
   *
   * The floor below is that threshold, expressed on the blue channel because
   * it is the one carrying the hue. It is a quarter of the console - the nav
   * rail, every ink panel, the primary button and every selected chip - so
   * getting it wrong is not a detail.
   */
  const ink = tokens.color.surface.ink;
  const [r, b] = [1, 5].map((i) => parseInt(ink.slice(i, i + 2), 16));

  assert.ok(b >= 0x55, `color.surface.ink = ${ink} is too dark for its hue to be visible`);
  assert.ok(b - r >= 25, `color.surface.ink = ${ink} is a grey, not an indigo`);

  // And still dark enough to carry white text, which is the constraint
  // pulling the other way.
  const lin = (c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const g = parseInt(ink.slice(3, 5), 16);
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const onWhite = 1.05 / (luminance + 0.05);
  assert.ok(onWhite >= 7, `white on color.surface.ink is ${onWhite.toFixed(1)}:1, below AAA`);
});

test('dark is not a greyscale, and not black', () => {
  // The request, in a test. A near-black with no hue in it is the default
  // every framework ships and it makes a product look like a settings page.
  const { surface } = tokens.dark.color;
  for (const [name, value] of Object.entries(surface)) {
    const [r, b] = [1, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
    assert.ok(b > r, `dark.color.surface.${name} = ${value} has no blue bias; it is a grey`);
    assert.ok(b - r >= 12, `dark.color.surface.${name} = ${value} is too close to neutral`);
  }

  // And the canvas is a colour rather than an absence of one.
  assert.notEqual(surface.paper, '#000000');
});

test('the rail stays legible when the action colour moves', () => {
  /*
   * accent.indigo lightens in dark so it works as link text on a dark ground.
   * The current nav item is filled with that same colour, so white text on it
   * drops to 2.9:1 - which is why text.onAccent exists and why it must differ
   * between the themes. If these two are ever equal, one of the two uses is
   * broken and nothing else will say so.
   */
  assert.notEqual(tokens.color.accent.indigo, tokens.dark.color.accent.indigo);
  assert.notEqual(tokens.color.text.onAccent, tokens.dark.color.text.onAccent);
});

test('every colour is uppercase hex or spaced rgba, in both themes', () => {
  for (const [path, value] of leaves(tokens.color)) {
    assert.ok(HEX.test(value) || RGBA.test(value), `color.${path} = "${value}" is malformed`);
  }
  // The dark theme is the half that gets edited by hand under time pressure,
  // so it gets the same check rather than being trusted.
  for (const [path, value] of leaves(tokens.dark.color)) {
    assert.ok(HEX.test(value) || RGBA.test(value), `dark.color.${path} = "${value}" is malformed`);
  }
});

test('every tinted pair has a dark counterpart, and it is a pair too', () => {
  // A half-themed palette is worse than an unthemed one: five pills adapt,
  // the sixth stays pale, and the one that did not is the one somebody reads
  // as a rendering bug.
  for (const group of ['module', 'pill', 'state']) {
    for (const name of Object.keys(tokens[group]).filter((k) => !k.startsWith('$'))) {
      const pair = tokens.dark[group]?.[name];
      assert.ok(pair, `${group}.${name} has no dark counterpart`);
      assert.ok(pair.bg, `dark.${group}.${name} has no bg`);
      assert.ok(pair.ink, `dark.${group}.${name} has no ink`);
    }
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
