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
  assert.equal(css.includes('--cos-$'), false);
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
    const names = [...match[4].matchAll(/(--cos-[a-z0-9-]+)\s*:/g)].map((m) => m[1]);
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
  assert.match(css, /\.cos-type-section-label \{[^}]*text-transform: uppercase/s);
});

test('a section label is the only type style in mono', () => {
  // "Mono is never used for body copy, only for ids, codes, timestamps and
  // section labels."
  const monoStyles = [...css.matchAll(/\.cos-type-([a-z-]+) \{[^}]*font-mono/gs)].map((m) => m[1]);
  assert.deepEqual(monoStyles, ['section-label']);
});

test('every type style carries all four values', () => {
  for (const [name, style] of Object.entries(tokens.type)) {
    if (name.startsWith('$')) continue;
    for (const part of ['size', 'weight', 'leading', 'tracking']) {
      assert.ok(style[part] !== undefined, `type.${name} is missing ${part}`);
    }
    assert.match(css, /\.cos-type-/, 'type utility classes are missing');
  }
});

test('the palette has not silently grown', () => {
  // The design system says: two surfaces, one action colour, one accent, four
  // module tints, a fixed semantic set - "Nothing else." A new colour is a
  // design decision, so it should fail here and be argued for, not slip in.
  assert.equal(Object.keys(tokens.color.surface).filter((k) => !k.startsWith('$')).length, 3);
  assert.equal(Object.keys(tokens.module).filter((k) => !k.startsWith('$')).length, 4);
  assert.equal(Object.keys(tokens.color.semantic).filter((k) => !k.startsWith('$')).length, 4);
  // Six tints, argued for in S4-WEB-20: the owner's reference look (2026-10-28)
  // colours four stat cards, chart series and one icon per nav section, and
  // four module tints cannot tell six neighbours apart. A seventh is another
  // argument, made here.
  assert.equal(Object.keys(tokens.tint).filter((k) => !k.startsWith('$')).length, 6);
});

test('every tint holds its text, its marks and its rail icon, in both themes', () => {
  /*
   * A tint does four jobs and each has its own floor. `ink` is text on `bg`
   * (4.5:1). `solid` is an icon tile with a white glyph and a chart mark on a
   * card - both graphics, so 3:1 (WCAG 1.4.11). `onRail` is a section icon on
   * the ink rail, which every accent repaints, so it is checked against all
   * of them in both themes.
   */
  const failures = [];
  const note = (name, ratio, min) => {
    if (ratio < min) failures.push(`${name} is ${ratio.toFixed(2)}:1, under ${min}`);
  };
  const accents = Object.entries(tokens.accent).filter(([k]) => !k.startsWith('$'));
  for (const [key, light] of Object.entries(tokens.tint)) {
    if (key.startsWith('$')) continue;
    for (const theme of ['light', 'dark']) {
      const v = { ...light, ...(theme === 'dark' ? tokens.dark.tint?.[key] : {}) };
      const card = themed(theme)('color.surface.card');
      note(`${theme}: tint.${key} ink on bg`, contrast(v.ink, v.bg), FLOOR);
      note(`${theme}: white on tint.${key} solid`, contrast('#FFFFFF', v.solid), 3);
      note(`${theme}: tint.${key} solid on card`, contrast(v.solid, card), 3);
      for (const [name, a] of accents) {
        note(`${theme}: tint.${key} onRail on ${name} rail`, contrast(light.onRail, theme === 'dark' ? a.darkInk : a.ink), 3);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('the chat colours hold every word and tick drawn on them, in both themes', () => {
  /*
   * WhatsApp's look, chosen by the owner for Messages (S4-MOB-28), but held
   * to our floors: a time in my bubble, a name in theirs, the count on the
   * send colour and the time of an unread chat in the list are all text; the
   * read ticks and the send button are graphics, so 3:1.
   */
  const failures = [];
  const note = (name, ratio, min) => {
    if (ratio < min) failures.push(`${name} is ${ratio.toFixed(2)}:1, under ${min}`);
  };
  for (const theme of ['light', 'dark']) {
    const c = { ...tokens.chat, ...(theme === 'dark' ? tokens.dark.chat : {}) };
    const get = themed(theme);
    const card = get('color.surface.card');
    note(`${theme}: primary text on own`, contrast(get('color.text.primary'), c.own), FLOOR);
    note(`${theme}: ownMeta on own`, contrast(c.ownMeta, c.own), FLOOR);
    note(`${theme}: primary text on other`, contrast(get('color.text.primary'), c.other), FLOOR);
    note(`${theme}: muted text on other`, contrast(get('color.text.muted'), c.other), FLOOR);
    note(`${theme}: onAction on action`, contrast(c.onAction, c.action), FLOOR);
    note(`${theme}: action on card`, contrast(c.action, card), FLOOR);
    note(`${theme}: read on own`, contrast(c.read, c.own), 3);
    note(`${theme}: action on wallpaper`, contrast(c.action, c.wallpaper), 3);
  }
  assert.deepEqual(failures, []);
});

test('radius never exceeds 22px outside the phone frame', () => {
  for (const [name, value] of Object.entries(tokens.radius)) {
    if (name.startsWith('$') || name === 'phone') continue;
    assert.ok(parseInt(value, 10) <= 22, `radius.${name} = ${value} breaks the 22px ceiling`);
  }
});

// ------------------------------------------------------------------ contrast

/*
 * 4.5:1 wherever text sits on colour, in both themes, for all six palettes.
 *
 * This was a claim in the handoff and a line in several comments, and it was
 * not true: when it was first measured, eleven pairs were under the floor.
 * Three of them were the selected chip in the teal, emerald and amber
 * palettes - which is to say half the colours a school can choose shipped a
 * chip that failed, and the only way to find out was to choose one. The rest
 * were the grey ladder: text.faint was 3.16:1 on white, and text.faint is
 * what every column header on the roster is painted with.
 *
 * None of that is the kind of thing an eye catches in review, because a
 * low-contrast label still looks fine to somebody who already knows what it
 * says. So it is arithmetic now, and it runs on every value rather than on
 * the ones somebody remembered to check.
 */
const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function channels(value) {
  const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value);
  if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
  return [...[1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)), 1];
}

/** Luminance of `fg` composited over `bg`, so a translucent token is judged as seen. */
function luminance(fg, bg) {
  const [r, g, b, a] = channels(fg);
  const [R, G, B] = channels(bg);
  const mix = [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)];
  const [x, y, z] = mix.map((c) => lin(c / 255));
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
}

function contrast(fg, bg) {
  const [hi, lo] = [luminance(fg, bg), luminance(bg, bg)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

/** The light value, or the dark override where the dark theme states one. */
const themed = (theme) => (path) => {
  const walk = (root) => path.split('.').reduce((o, k) => o?.[k], root);
  return (theme === 'dark' ? walk(tokens.dark) : undefined) ?? walk(tokens);
};

const FLOOR = 4.5;

test('text meets 4.5:1 on every surface it is painted on, in both themes', () => {
  const failures = [];
  for (const theme of ['light', 'dark']) {
    const get = themed(theme);
    for (const surface of ['card', 'paper']) {
      const bg = get(`color.surface.${surface}`);
      // `disabled` is the one deliberate exception: WCAG exempts disabled
      // controls, and a disabled field that reads as strongly as a live one
      // is a field people keep trying to type into.
      for (const name of ['primary', 'secondary', 'muted', 'faint']) {
        const ratio = contrast(get(`color.text.${name}`), bg);
        if (ratio < FLOOR) {
          failures.push(`${theme}: text.${name} on ${surface} is ${ratio.toFixed(2)}:1`);
        }
      }
      for (const name of ['success', 'warning', 'danger']) {
        const ratio = contrast(get(`color.semantic.${name}`), bg);
        if (ratio < FLOOR) {
          failures.push(`${theme}: semantic.${name} on ${surface} is ${ratio.toFixed(2)}:1`);
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('every tinted pair carries its own ink at 4.5:1, in both themes', () => {
  // module, pill and state are all bg/ink pairs holding small text - a chip,
  // a tag, the line in a screen state. A pair that fails is a label that is
  // there and cannot be read, which is worse than one that is absent.
  const failures = [];
  for (const theme of ['light', 'dark']) {
    for (const group of ['module', 'pill', 'state']) {
      const src = theme === 'dark' ? tokens.dark[group] : tokens[group];
      for (const [name, pair] of Object.entries(src)) {
        if (name.startsWith('$')) continue;
        const ratio = contrast(pair.ink, pair.bg);
        if (ratio < FLOOR) {
          failures.push(`${theme}: ${group}.${name} is ${ratio.toFixed(2)}:1`);
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('every brand holds 4.5:1 on its own surfaces, in both themes', () => {
  /*
   * A brand replaces the paper and the card as well as the accent, so the
   * accent is checked against the brand's own surfaces, not the default ones
   * the accent test uses. The semantic colours (danger, success) still sit on
   * the brand's card, so they are checked there too.
   */
  const failures = [];
  const note = (name, ratio, min) => {
    if (ratio < min) failures.push(`${name} is ${ratio.toFixed(2)}:1, under ${min}`);
  };

  for (const [key, b] of Object.entries(tokens.brand)) {
    if (key.startsWith('$')) continue;
    const themes = [
      { name: key, c: tokens.color, p: '', t: tokens.color.text, sem: tokens.color.semantic },
      { name: `${key}/dark`, c: tokens.dark.color, p: 'dark', t: tokens.dark.color.text, sem: tokens.dark.color.semantic ?? tokens.color.semantic },
    ];
    for (const { name, p, t, sem } of themes) {
      const f = (field) => (p ? b[`dark${field[0].toUpperCase()}${field.slice(1)}`] : b[field]);
      const onAccent = t.onAccent ?? tokens.color.text.onAccent;
      note(`${name}: onAccent on base`, contrast(onAccent, f('base')), FLOOR);
      note(`${name}: base on card`, contrast(f('base'), f('card')), FLOOR);
      note(`${name}: base on paper`, contrast(f('base'), f('paper')), FLOOR);
      note(`${name}: deep on card`, contrast(f('deep'), f('card')), FLOOR);
      note(`${name}: selectedInk on selectedBg`, contrast(f('selectedInk'), f('selectedBg')), FLOOR);
      note(`${name}: onInk on ink`, contrast(tokens.color.text.onInk, f('ink')), 7);
      note(`${name}: primary text on card`, contrast(t.primary, f('card')), FLOOR);
      note(`${name}: muted text on paper`, contrast(t.muted, f('paper')), FLOOR);
      note(`${name}: danger on card`, contrast(sem.danger, f('card')), FLOOR);
    }
  }
  assert.deepEqual(failures, []);
});

test('a brand goes past the school corner ceiling, but not past 40px', () => {
  for (const [key, b] of Object.entries(tokens.brand)) {
    if (key.startsWith('$') || !b.shape) continue;
    for (const [name, value] of Object.entries(b.shape)) {
      if (name.startsWith('$')) continue;
      assert.ok(parseInt(value, 10) <= 64, `brand.${key}.shape.${name} = ${value}`);
      if (name !== 'button') assert.ok(parseInt(value, 10) <= 40, `brand.${key}.shape.${name} = ${value} is past 40px`);
    }
  }
});

test('a brand look holds its text and its fills', () => {
  /*
   * The learning app's hero carries white headlines (4.5:1), its call to
   * action carries its own ink (4.5:1), every cover is a pair that a white
   * icon and title sit on (3:1, large text), and the mint and highlight tints
   * carry their inks (4.5:1). Both themes.
   */
  const failures = [];
  const note = (name, ratio, min) => {
    if (ratio < min) failures.push(`${name} is ${ratio.toFixed(2)}:1, under ${min}`);
  };
  for (const [key, b] of Object.entries(tokens.brand)) {
    if (key.startsWith('$') || !b.look) continue;
    for (const dark of [false, true]) {
      const f = (n) => b.look[dark ? `dark${n[0].toUpperCase()}${n.slice(1)}` : n];
      const th = `${key}${dark ? '/dark' : ''}`;
      for (const end of ['heroFrom', 'heroTo']) note(`${th}: onHero on ${end}`, contrast(f('onHero'), f(end)), FLOOR);
      note(`${th}: onCta on cta`, contrast(f('onCta'), f('cta')), FLOOR);
      note(`${th}: mintInk on mint`, contrast(f('mintInk'), f('mint')), FLOOR);
      note(`${th}: highlightInk on highlight`, contrast(f('highlightInk'), f('highlight')), FLOOR);
      // The yellow progress fill on the hero is a graphic, not text: 3:1
      // against both ends of the gradient (WCAG 1.4.11).
      for (const end of ['heroFrom', 'heroTo']) note(`${th}: cta fill on ${end}`, contrast(f('cta'), f(end)), 3);
      for (let i = 0; i < 6; i++) {
        for (const end of ['From', 'To']) {
          note(`${th}: white on cover${i}${end}`, contrast('#FFFFFF', f(`cover${i}${end}`)), 3);
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('a warm call to action is a fill with dark ink, never words on white', () => {
  /*
   * The learning app's yellow is the loudest thing on its screens and the
   * least legible: white on it, or it as text on a white card, is under 2:1.
   * So the rule is arithmetic too: where white cannot sit on the cta, its own
   * ink must be the dark one, and hold 7:1 (it labels the one button a child
   * has to find); and the brand's link and fill colour (base) is never the
   * yellow, so nothing that inherits "the accent" as text turns yellow.
   */
  const failures = [];
  for (const [key, b] of Object.entries(tokens.brand)) {
    if (key.startsWith('$') || !b.look) continue;
    for (const dark of [false, true]) {
      const f = (n) => b.look[dark ? `dark${n[0].toUpperCase()}${n.slice(1)}` : n];
      const th = `${key}${dark ? '/dark' : ''}`;
      const whiteOnCta = contrast('#FFFFFF', f('cta'));
      if (whiteOnCta < FLOOR) {
        if (luminance(f('onCta'), f('onCta')) > 0.1) failures.push(`${th}: white fails on cta, but onCta is not dark`);
        const ratio = contrast(f('onCta'), f('cta'));
        if (ratio < 7) failures.push(`${th}: onCta on cta is ${ratio.toFixed(2)}:1, under 7`);
      }
      const base = dark ? b.darkBase : b.base;
      if (base.toUpperCase() === f('cta').toUpperCase()) failures.push(`${th}: base is the cta`);
    }
  }
  assert.deepEqual(failures, []);
});

test('each product brand is told apart from the others at a glance', () => {
  /*
   * Transport and the LMS are sold alone (ADR-0026) and share a shape, so
   * their colours are all that tells a parent which app they are in. No two
   * brands share a base, a band or a call to action.
   */
  const failures = [];
  const seen = new Map();
  for (const [key, b] of Object.entries(tokens.brand)) {
    if (key.startsWith('$')) continue;
    const marks = { base: b.base, heroFrom: b.look?.heroFrom, cta: b.look?.cta };
    for (const [field, value] of Object.entries(marks)) {
      if (!value) continue;
      const id = `${field}:${value.toUpperCase()}`;
      if (seen.has(id)) failures.push(`brand.${key}.${field} is brand.${seen.get(id)}'s too`);
      else seen.set(id, key);
    }
  }
  assert.ok(tokens.brand.transport, 'brand.transport exists');
  assert.deepEqual(failures, []);
});

test('every accent palette holds 4.5:1 everywhere text sits on them', () => {
  /*
   * Six palettes times both themes times every place the accent carries
   * text: filled (the current nav item, the primary button), as link text on
   * each surface, and as the ink of its own selected chip.
   *
   * The ink surface is held to 7:1 rather than 4.5 because it is a quarter of
   * the console - the whole nav rail - and white on it is read all day.
   */
  const failures = [];
  const note = (name, ratio, min) => {
    if (ratio < min) failures.push(`${name} is ${ratio.toFixed(2)}:1, under ${min}`);
  };

  for (const [key, a] of Object.entries(tokens.accent)) {
    if (key.startsWith('$')) continue;

    note(`${key}: onAccent on base`, contrast(tokens.color.text.onAccent, a.base), FLOOR);
    note(`${key}: base on card`, contrast(a.base, tokens.color.surface.card), FLOOR);
    note(`${key}: base on paper`, contrast(a.base, tokens.color.surface.paper), FLOOR);
    note(`${key}: deep on card`, contrast(a.deep, tokens.color.surface.card), FLOOR);
    note(`${key}: selectedInk on selectedBg`, contrast(a.selectedInk, a.selectedBg), FLOOR);
    note(`${key}: onInk on ink`, contrast(tokens.color.text.onInk, a.ink), 7);

    const dark = tokens.dark.color;
    note(`${key}/dark: onAccent on darkBase`, contrast(dark.text.onAccent, a.darkBase), FLOOR);
    note(`${key}/dark: darkBase on card`, contrast(a.darkBase, dark.surface.card), FLOOR);
    note(`${key}/dark: darkBase on paper`, contrast(a.darkBase, dark.surface.paper), FLOOR);
    note(`${key}/dark: darkDeep on card`, contrast(a.darkDeep, dark.surface.card), FLOOR);
    note(
      `${key}/dark: darkSelectedInk on darkSelectedBg`,
      contrast(a.darkSelectedInk, a.darkSelectedBg),
      FLOOR,
    );
    note(`${key}/dark: onInk on darkInk`, contrast(tokens.color.text.onInk, a.darkInk), 7);
  }

  assert.deepEqual(failures, []);
});

test('the nav rail stays readable at every level of emphasis', () => {
  // onInkSoft is a nav item you are not on and is read as often as the one
  // you are; onInkMuted is a count beside it and is held to the large-text
  // floor, because it is never a sentence.
  for (const theme of ['light', 'dark']) {
    const ink = themed(theme)('color.surface.ink');
    assert.ok(contrast(tokens.color.text.onInkSoft, ink) >= FLOOR, `${theme}: onInkSoft on ink`);
    assert.ok(contrast(tokens.color.text.onInkMuted, ink) >= 3, `${theme}: onInkMuted on ink`);
  }
});

// ------------------------------------------------------------- scale and depth

test('the type scale has a break in it rather than seven even steps', () => {
  /*
   * The point of the scale, as a test. A page title and a field label used to
   * be 25px and 12.5px with five sizes crowded between them, and the eye
   * could not rank what it was looking at. What makes a scale legible is not
   * the number of steps but that the display register and the reading
   * register are visibly different things.
   */
  const size = (name) => parseFloat(tokens.type[name].size);

  assert.ok(size('pageTitle') > size('metric'), 'the screen names itself before it shouts a number');
  assert.ok(
    size('metric') / size('cardTitle') >= 1.5,
    'there is no real break between the display sizes and the reading sizes',
  );
  // And the reading register stays dense: doubling type to show hierarchy
  // just fits less of the roster on the screen.
  assert.ok(size('cardTitle') <= 18, 'cardTitle has drifted into the display register');

  // Descending, with no two steps equal - rowTitle and body were both 12.5px,
  // which is how a row's name ended up distinguished only by its weight.
  const order = ['pageTitle', 'metric', 'cardTitle', 'rowTitle', 'body', 'meta', 'sectionLabel'];
  const sizes = order.map(size);
  for (let i = 1; i < sizes.length; i += 1) {
    assert.ok(sizes[i] < sizes[i - 1], `type.${order[i]} is not below type.${order[i - 1]}`);
  }
});

test('spacing is a rhythm rather than four values chosen separately', () => {
  // 9 / 14 / 18 / 24 was the old set, and 14 and 18 read as the same amount.
  const steps = ['tight', 'base', 'loose', 'section'].map((k) => parseFloat(tokens.space[k]));
  for (const value of steps) {
    assert.equal(value % 4, 0, `space is off the 4px grid: ${value}px`);
  }
  for (let i = 1; i < steps.length; i += 1) {
    assert.ok(
      steps[i] / steps[i - 1] >= 1.4,
      `${steps[i - 1]}px and ${steps[i]}px are too close to read as different amounts`,
    );
  }
});

test('elevation is three levels, layered, and heavier at each one', () => {
  /*
   * Depth is a hierarchy: it only means anything while most of the page sits
   * at the bottom of it. Three names, and each one two shadows rather than
   * one, because a single blur reads as a grey halo rather than as light.
   */
  for (const theme of ['light', 'dark']) {
    const shadow = theme === 'dark' ? tokens.dark.shadow : tokens.shadow;
    const names = Object.keys(shadow).filter((k) => !k.startsWith('$'));
    assert.deepEqual(names, ['card', 'raised', 'modal'], `${theme} has the wrong set of levels`);

    for (const name of names) {
      assert.ok(
        shadow[name].split('),').length >= 2,
        `${theme}.shadow.${name} is a single shadow, which reads as a halo`,
      );
    }
  }

  // Dark separates by light, not by shadow: a shadow on a 1.3% canvas has
  // nothing left to darken, so each dark level carries an inset highlight on
  // the top edge instead.
  for (const name of ['card', 'raised', 'modal']) {
    assert.match(tokens.dark.shadow[name], /^inset /, `dark.shadow.${name} has no top highlight`);
  }

  // And the dark surfaces are what actually carry the depth there, so they
  // have to be ordered: the canvas below, the record above it, ink above
  // that. Light runs the other way round and has its own test.
  const lum = (hex) => luminance(hex, hex);
  const { paper, card, ink } = tokens.dark.color.surface;
  assert.ok(lum(paper) < lum(card), 'the dark canvas is not below the card it holds');
  assert.ok(lum(card) < lum(ink), 'dark ink does not sit above an ordinary record');
});

test('motion is named rather than typed in at each call site', () => {
  // The press scale and its spring were literals inside one button, which is
  // how the other controls ended up with no press at all.
  for (const key of ['fast', 'base', 'slow']) {
    assert.match(tokens.motion[key], /^\d+ms$/, `motion.${key} is not a duration`);
  }
  assert.ok(Number(tokens.motion.pressScale) < 1, 'a press moves inwards');
  assert.ok(Number(tokens.motion.pressScale) >= 0.95, 'a press this deep moves the label');
  assert.match(tokens.motion.ease, /^cubic-bezier\(/);
});

// ------------------------------------------------------------------ mobile

test("the phone's type scale descends, and reads at arm's length", () => {
  /*
   * S3-MOB-15. The phone has its own scale because it is read further away,
   * in worse light, on worse screens - and in Hindi. Three rules, each a way
   * the scale could quietly stop doing its job.
   */
  const scale = tokens.mobile.type;
  const order = ['display', 'metric', 'headline', 'title', 'subtitle', 'body', 'label', 'caption', 'overline'];
  assert.deepEqual(Object.keys(scale).filter((k) => !k.startsWith('$')), order);
  const size = (name) => parseFloat(scale[name].size);
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(size(order[i]) < size(order[i - 1]), `mobile.type.${order[i]} is not below ${order[i - 1]}`);
  }

  // Body on a phone is never the console's 13: that is where Devanagari's
  // matras start to merge on a 720p screen.
  assert.ok(size('body') >= 15, 'mobile body copy has shrunk below 15px');
  assert.ok(size('caption') >= 12, 'a caption under 12px is small print');

  // Anything that wraps needs room above and below the line for Hindi.
  for (const name of ['title', 'subtitle', 'body', 'caption']) {
    assert.ok(Number(scale[name].leading) >= 1.3, `mobile.type.${name} leading is too tight for Devanagari`);
  }
  for (const name of order) {
    for (const part of ['size', 'weight', 'leading', 'tracking']) {
      assert.ok(scale[name][part] !== undefined, `mobile.type.${name} is missing ${part}`);
    }
  }
});

test('a phone target is a thumb, not a mouse', () => {
  const phone = parseFloat(tokens.mobile.layout.touchTarget);
  assert.ok(phone >= 48, 'mobile touch target is under 48dp');
  assert.ok(phone > parseFloat(tokens.layout.touchTarget), 'the phone target should be larger than the console one');
});

test("the phone's corners stay under the ceiling too", () => {
  for (const [name, value] of Object.entries(tokens.mobile.radius)) {
    if (name.startsWith('$')) continue;
    assert.ok(parseInt(value, 10) <= 22, `mobile.radius.${name} = ${value} breaks the 22px ceiling`);
  }
});

test('the phone adds no colour', () => {
  // The kit is built from the palette, not beside it. A colour under
  // `mobile` would be one the console never sees and no contrast test reads.
  const colourish = /^(#|rgba?\()/;
  for (const [path, value] of leaves(tokens.mobile)) {
    assert.ok(!colourish.test(value), `mobile.${path} = "${value}" is a colour; it belongs in the palette`);
  }
});

test('phone motion is quick, except where watching it is the point', () => {
  const ms = (v) => parseInt(v, 10);
  const { enter, stagger, fill, shimmer, celebrate } = tokens.mobile.motion;
  assert.ok(ms(enter) >= 150 && ms(enter) <= 300, 'an entrance outside 150-300ms');
  assert.ok(ms(stagger) <= 60, 'a stagger long enough to be waited for');
  assert.ok(ms(fill) <= 900, 'a ring that takes longer than a glance to fill');
  assert.ok(ms(shimmer) >= 1000, 'a shimmer fast enough to flicker');
  assert.ok(ms(celebrate) <= 2000, 'a celebration long enough to be in the way');
});

test('Hindi has a face of its own in both stacks', () => {
  // Plus Jakarta Sans and JetBrains Mono have no Devanagari. Without a named
  // second family, a Hindi screen falls through to whatever the phone ships.
  for (const name of ['sans', 'mono', 'ui', 'display']) {
    assert.match(tokens.font[name], /^'[^']+', 'Noto Sans Devanagari'/, `font.${name} has no Devanagari fallback`);
  }
  // And Tamil, for the console's two faces (S3-WEB-10 names it; S4-WEB-20 kept it).
  for (const name of ['ui', 'display']) {
    assert.match(tokens.font[name], /'Noto Sans Tamil'/, `font.${name} has no Tamil fallback`);
  }
});

test('no type style is squeezed: no negative tracking, nothing heavier than 700', () => {
  /*
   * S4-WEB-20, from the owner: the old titles were 800 weight at -0.8px and
   * read cramped. Tightening a face is a decision about one face at one size,
   * and it was being made for every heading in the product; this keeps it
   * from creeping back one style at a time.
   */
  for (const [name, style] of Object.entries(tokens.type)) {
    if (name.startsWith('$')) continue;
    assert.ok(!String(style.tracking).startsWith('-'), `type.${name} has negative tracking ${style.tracking}`);
    assert.ok(Number(style.weight) <= 700, `type.${name} is ${style.weight}, heavier than 700`);
  }
});

test('titles and numbers are set in the display face, reading text in the UI face', () => {
  const familyOf = (name) =>
    new RegExp(`\\.cos-type-${name} \\{[^}]*font-family: var\\(--cos-font-([a-z]+)\\)`).exec(css)?.[1];
  for (const name of ['page-title', 'metric', 'card-title']) assert.equal(familyOf(name), 'display', name);
  for (const name of ['row-title', 'body', 'meta']) assert.equal(familyOf(name), 'ui', name);
  assert.equal(familyOf('section-label'), 'mono');
});
