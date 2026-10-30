#!/usr/bin/env node
/**
 * Emits the Flutter side of the design system from src/tokens.json:
 * apps/mobile/lib/src/theme/ais_tokens.dart.
 *
 * The same file build-css.mjs reads, walked the same way - keys beginning with
 * $ are documentation and skipped, and `dark` is not a group but a set of
 * overrides on the light tree. Choosing Flutter means the design system is
 * implemented twice; this is what stops it being decided twice.
 *
 * What changes with the theme goes on `AisTokens`, a ThemeExtension with a
 * `light` and a `dark` constant: the colours (color, module, pill, state) and
 * the shadows. What does not - radius, space, layout, type, motion, font -
 * goes on plain `abstract final` classes of constants, because a radius that
 * lerps between themes is a radius nobody asked for.
 *
 * Unlike the CSS, the output is committed. A Flutter developer should not need
 * Node to run the app, so CI regenerates it and fails on a diff instead - the
 * same arrangement as contracts/openapi.json.
 *
 * The school accents (`accent` at the root) are emitted as `AisAccents`, with
 * `AisTokens.withAccent` to lay one over a theme - the same five overrides the
 * console's [data-accent] makes (scripts/accent-fields.mjs). The phone's own
 * register (`mobile` at the root) becomes AisMobileType, AisMobileLayout,
 * AisMobileRadius and AisMobileMotion.
 *
 * Run: pnpm --filter @ai-school/tokens build:dart
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
import { ACCENT_FIELDS, darkField } from './accent-fields.mjs';

const PKG = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(PKG, '..', '..');
const OUT = join(ROOT, 'apps', 'mobile', 'lib', 'src', 'theme', 'ais_tokens.dart');
const tokens = JSON.parse(readFileSync(join(PKG, 'src', 'tokens.json'), 'utf8'));

/** The groups whose values differ between light and dark. */
const THEMED_COLOR = ['color', 'module', 'pill', 'state', 'tint'];
const THEMED_SHADOW = 'shadow';

const camel = (parts) =>
  parts.map((p, i) => (i === 0 ? p : p[0].toUpperCase() + p.slice(1))).join('');

const doc = (node) => Object.entries(node).filter(([k]) => !k.startsWith('$'));

/** @returns {Array<[string, string]>} [camelName, value] for every string leaf */
function flatten(node, path = []) {
  const out = [];
  for (const [key, value] of doc(node)) {
    const next = [...path, key];
    if (typeof value === 'string') out.push([camel(next), value]);
    else if (value && typeof value === 'object') out.push(...flatten(value, next));
  }
  return out;
}

function fail(message) {
  console.error(`\n  build-dart: ${message}\n`);
  process.exit(1);
}

// ------------------------------------------------------------------ values

function hex2(n) {
  return n.toString(16).toUpperCase().padStart(2, '0');
}

/** '#2E3A69' -> Color(0xFF2E3A69); 'rgba(15, 18, 24, 0.07)' -> Color(0x120F1218) */
function color(value, where) {
  const h = /^#([0-9A-F]{6})$/i.exec(value);
  if (h) return `Color(0xFF${h[1].toUpperCase()})`;
  const r = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);
  if (r) {
    const [, red, green, blue, alpha] = r;
    const a = Math.round(Number(alpha) * 255);
    return `Color(0x${hex2(a)}${hex2(+red)}${hex2(+green)}${hex2(+blue)})`;
  }
  return fail(`${where} is "${value}", which is neither #RRGGBB nor rgba().`);
}

/** '16px' -> '16', '-0.8px' -> '-0.8'. Anything else is a token we cannot place. */
function px(value, where) {
  const m = /^(-?[\d.]+)(px)?$/.exec(value);
  if (!m) return fail(`${where} is "${value}"; expected a pixel length.`);
  return num(m[1]);
}

/** Dart wants a double literal where a double goes; '16' works, '16.0' reads as one. */
function num(s) {
  const n = Number(s);
  return Number.isInteger(n) ? `${n}.0` : `${n}`;
}

/**
 * A CSS box-shadow list as Flutter BoxShadows.
 *
 * Layers split on commas outside parentheses, since rgba() carries its own.
 * `inset` layers are dropped: Flutter's BoxShadow paints outside the box only,
 * and the dark theme's inset is a one-pixel top highlight that a card can draw
 * as a border when it wants one.
 */
function shadows(value, where) {
  const layers = value.split(/,(?![^(]*\))/).map((s) => s.trim());
  const out = [];
  for (const layer of layers) {
    if (layer.startsWith('inset')) continue;
    const m = /^(-?[\d.]+)(?:px)? (-?[\d.]+)(?:px)? (-?[\d.]+)(?:px)?(?: (-?[\d.]+)(?:px)?)? (rgba\([^)]*\)|#[0-9A-F]{6})$/i.exec(layer);
    if (!m) return fail(`${where} has a layer Flutter cannot express: "${layer}".`);
    const [, x, y, blur, spread = '0', c] = m;
    out.push(
      `BoxShadow(offset: Offset(${num(x)}, ${num(y)}), blurRadius: ${num(blur)}, spreadRadius: ${num(spread)}, color: ${color(c, where)})`,
    );
  }
  return `[${out.join(', ')}]`;
}

function ms(value, where) {
  const m = /^(\d+)ms$/.exec(value);
  if (!m) return fail(`${where} is "${value}"; expected milliseconds.`);
  return `Duration(milliseconds: ${m[1]})`;
}

function cubic(value, where) {
  const m = /^cubic-bezier\(([^)]*)\)$/.exec(value);
  if (!m) return fail(`${where} is "${value}"; expected cubic-bezier().`);
  return `Cubic(${m[1].split(',').map((s) => num(s.trim())).join(', ')})`;
}

/** "'Plus Jakarta Sans', system-ui, sans-serif" -> 'Plus Jakarta Sans'. The generics are CSS-only. */
function family(value) {
  const m = /^'([^']+)'/.exec(value);
  return m ? m[1] : value.split(',')[0].trim();
}

/**
 * The named families after the first: "'Plus Jakarta Sans', 'Noto Sans
 * Devanagari', system-ui" -> ['Noto Sans Devanagari']. Flutter's
 * fontFamilyFallback, which is how a Hindi glyph finds a face that has it.
 * Only quoted names: the unquoted ones are CSS generics a phone does not have.
 */
function fallbacks(value) {
  return [...value.matchAll(/'([^']+)'/g)].map((m) => m[1]).slice(1);
}

// ------------------------------------------------------------------ themed

const lightColors = THEMED_COLOR.flatMap((g) => flatten(tokens[g], [g]));
const lightShadows = flatten(tokens[THEMED_SHADOW], [THEMED_SHADOW]);

const dark = tokens.dark ?? {};
const darkOverrides = new Map([
  ...THEMED_COLOR.flatMap((g) => (dark[g] ? flatten(dark[g], [g]) : [])),
  ...(dark[THEMED_SHADOW] ? flatten(dark[THEMED_SHADOW], [THEMED_SHADOW]) : []),
]);

// The same guard build-css.mjs keeps: a dark path the light tree never
// declares is a typo whose only symptom would be one colour not changing.
const known = new Set([...lightColors, ...lightShadows].map(([n]) => n));
const orphans = [...darkOverrides.keys()].filter((n) => !known.has(n));
if (orphans.length) fail(`the dark theme overrides names the light theme never declares: ${orphans.join(', ')}`);
// The console's own look (S4-WEB-29) is web only: the phones never read it,
// in either theme, so its dark half is skipped here rather than refused.
const WEB_ONLY = ['console'];
const unthemed = doc(dark)
  .map(([k]) => k)
  .filter((k) => !THEMED_COLOR.includes(k) && k !== THEMED_SHADOW && !WEB_ONLY.includes(k));
if (unthemed.length) fail(`the dark theme overrides ${unthemed.join(', ')}, which the Dart emitter does not theme.`);

const fields = [
  ...lightColors.map(([name]) => ({ name, type: 'Color', lerp: (a, b) => `Color.lerp(${a}, ${b}, t)!` })),
  ...lightShadows.map(([name]) => ({ name, type: 'List<BoxShadow>', lerp: (a, b) => `BoxShadow.lerpList(${a}, ${b}, t)!` })),
];

function instance(theme) {
  const value = (name, light) => (theme === 'dark' && darkOverrides.has(name) ? darkOverrides.get(name) : light);
  return [
    ...lightColors.map(([name, v]) => `    ${name}: ${color(value(name, v), `${theme} ${name}`)},`),
    ...lightShadows.map(([name, v]) => `    ${name}: ${shadows(value(name, v), `${theme} ${name}`)},`),
  ];
}

// ------------------------------------------------------------------ static

function constants(className, group, describe, render) {
  const lines = [`/// ${describe}`, `abstract final class ${className} {`];
  for (const [name, v] of flatten(tokens[group])) {
    const [type, expr] = render(name, v, `${group}.${name}`);
    lines.push(`  static const ${type} ${name} = ${expr};`);
  }
  lines.push('}');
  return lines;
}

const WEIGHTS = { 100: 'w100', 200: 'w200', 300: 'w300', 400: 'w400', 500: 'w500', 600: 'w600', 700: 'w700', 800: 'w800', 900: 'w900' };
function weight(value, where) {
  if (!WEIGHTS[value]) fail(`${where} is "${value}"; expected a font weight from 100 to 900.`);
  return `FontWeight.${WEIGHTS[value]}`;
}

/**
 * One class of TextStyles from a group of type tokens. A style is mono when
 * it says so (`family: "mono"`) or is the console's sectionLabel, which
 * predates the field.
 */
function typeStyles(className, group, where, describe) {
  const lines = [...describe.map((d) => `/// ${d}`), `abstract final class ${className} {`];
  for (const [name, style] of doc(group)) {
    const size = Number(px(style.size, `${where}.${name}.size`));
    // em tracking is relative to the size; Flutter wants logical pixels.
    const tracking = style.tracking.endsWith('em')
      ? num(Number((parseFloat(style.tracking) * size).toFixed(3)))
      : px(style.tracking, `${where}.${name}.tracking`);
    const mono = style.family === 'mono' || name === 'sectionLabel';
    if (style.family && !['mono', 'sans'].includes(style.family)) {
      fail(`${where}.${name}.family is "${style.family}"; expected sans or mono.`);
    }
    const fam = mono ? 'AisFont.mono' : 'AisFont.sans';
    const fallback = mono ? 'AisFont.monoFallback' : 'AisFont.sansFallback';
    lines.push(
      `  static const TextStyle ${name} = TextStyle(fontFamily: ${fam}, fontFamilyFallback: ${fallback}, fontSize: ${num(size)}, fontWeight: ${weight(style.weight, `${where}.${name}.weight`)}, height: ${num(style.leading)}, letterSpacing: ${tracking});`,
    );
  }
  lines.push('}');
  return lines;
}

// ------------------------------------------------------------------ accents

/*
 * The six school accents, each a light and a dark set of five colours, and
 * `AisTokens.withAccent`, which lays one over the theme the way
 * [data-accent] does in the console. The phone uses them for its flavour
 * (parent, student, teacher - lib/src/flavor.dart says which is which); a
 * school's own choice can arrive through the same method.
 */
const accentKeys = doc(tokens.accent ?? {}).map(([k]) => k);
const accentFieldNames = Object.keys(ACCENT_FIELDS);
const dartField = (path) => camel(path.split('.'));

for (const key of accentKeys) {
  for (const field of accentFieldNames) {
    for (const f of [field, darkField(field)]) {
      if (!tokens.accent[key][f]) fail(`accent.${key} has no ${f}.`);
    }
  }
}

function accentShades(key, theme) {
  const a = tokens.accent[key];
  const args = accentFieldNames.map((field) => {
    const v = theme === 'dark' ? a[darkField(field)] : a[field];
    return `${field}: ${color(v, `accent.${key}.${field}`)}`;
  });
  return `AisAccentShades(${args.join(', ')})`;
}

const accentLines = [
  '/// One accent in one theme: the five colours an accent repaints.',
  '@immutable',
  'class AisAccentShades {',
  `  const AisAccentShades({${accentFieldNames.map((f) => `required this.${f}`).join(', ')}});`,
  '',
  ...accentFieldNames.map((f) => `  /// Lays over \`${dartField(ACCENT_FIELDS[f])}\`.\n  final Color ${f};`),
  '}',
  '',
  '/// A school accent, both themes. `name` is what a picker shows.',
  '@immutable',
  'class AisAccent {',
  '  const AisAccent({required this.key, required this.name, required this.light, required this.dark});',
  '',
  '  final String key;',
  '  final String name;',
  '  final AisAccentShades light;',
  '  final AisAccentShades dark;',
  '',
  '  AisAccentShades of(Brightness brightness) => brightness == Brightness.dark ? dark : light;',
  '}',
  '',
  '/// The six accents a school can choose, contrast-checked in packages/tokens.',
  'abstract final class AisAccents {',
  ...accentKeys.map(
    (key) =>
      `  static const AisAccent ${key} = AisAccent(key: '${key}', name: '${tokens.accent[key].$name ?? key}', light: ${accentShades(key, 'light')}, dark: ${accentShades(key, 'dark')});`,
  ),
  '',
  `  static const List<AisAccent> all = [${accentKeys.join(', ')}];`,
  '}',
];

const withAccent = [
  '  /// These tokens with [accent] laid over them: the action colour, its',
  '  /// hover, the selected tint and the ink surface - what [data-accent] does',
  '  /// in the console, from the same table (scripts/accent-fields.mjs).',
  '  AisTokens withAccent(AisAccentShades accent) => copyWith(',
  ...accentFieldNames.map((f) => `    ${dartField(ACCENT_FIELDS[f])}: accent.${f},`),
  '  );',
];

// ------------------------------------------------------------------ brands

/*
 * A brand is an accent and the two surfaces under every card: the whole look
 * of an app that is not a school's (the standalone learning app). It is not an
 * accent - a school never picks one, and the console never lists it - so it
 * has its own table and its own method, `AisTokens.withBrand`.
 */
const brandKeys = doc(tokens.brand ?? {}).map(([k]) => k);
for (const key of brandKeys) {
  for (const field of [...accentFieldNames, 'paper', 'card']) {
    for (const f of [field, darkField(field)]) {
      if (!tokens.brand[key][f]) fail(`brand.${key} has no ${f}.`);
    }
  }
}

/*
 * A brand may carry a `look`: colours only its own app uses (the learning
 * app's hero gradient, call-to-action and cover palettes). Every brand with
 * one names the same fields, light and `dark` + Capitalised.
 */
const lookKeys = brandKeys.filter((k) => tokens.brand[k].look);
const lookFields = lookKeys.length
  ? Object.keys(tokens.brand[lookKeys[0]].look).filter((f) => !f.startsWith('$') && !f.startsWith('dark'))
  : [];
for (const key of lookKeys) {
  for (const f of lookFields) {
    for (const n of [f, darkField(f)]) {
      if (!tokens.brand[key].look[n]) fail(`brand.${key}.look has no ${n}.`);
    }
  }
}

function lookSide(key, theme) {
  const look = tokens.brand[key].look;
  if (!look) return 'null';
  const args = lookFields.map((f) => {
    const n = theme === 'dark' ? darkField(f) : f;
    return `${f}: ${color(look[n], `brand.${key}.look.${n}`)}`;
  });
  return `AisBrandLook(${args.join(', ')})`;
}

const shapeKeys = brandKeys.filter((k) => tokens.brand[k].shape);
const shapeFields = shapeKeys.length
  ? Object.keys(tokens.brand[shapeKeys[0]].shape).filter((f) => !f.startsWith('$'))
  : [];
function shapeOf(key) {
  const shape = tokens.brand[key].shape;
  if (!shape) return 'null';
  const args = shapeFields.map((f) => {
    if (!shape[f]) fail(`brand.${key}.shape has no ${f}.`);
    return `${f}: ${px(shape[f], `brand.${key}.shape.${f}`)}`;
  });
  return `AisBrandShape(${args.join(', ')})`;
}

function brandSide(key, theme) {
  const b = tokens.brand[key];
  const name = (f) => (theme === 'dark' ? darkField(f) : f);
  const accent = accentFieldNames.map((f) => `${f}: ${color(b[name(f)], `brand.${key}.${name(f)}`)}`);
  return `AisBrandShades(accent: AisAccentShades(${accent.join(', ')}), paper: ${color(b[name('paper')], `brand.${key}.${name('paper')}`)}, card: ${color(b[name('card')], `brand.${key}.${name('card')}`)}, look: ${lookSide(key, theme)})`;
}

const brandLines = [
  ...(lookFields.length
    ? [
        '/// Colours only one brand app uses, in one theme (tokens.json, brand.*.look).',
        '@immutable',
        'class AisBrandLook {',
        `  const AisBrandLook({${lookFields.map((f) => `required this.${f}`).join(', ')}});`,
        '',
        ...lookFields.map((f) => `  final Color ${f};`),
        '}',
        '',
      ]
    : []),
  '/// One brand in one theme: an accent and the two surfaces under every card.',
  '@immutable',
  'class AisBrandShades {',
  '  const AisBrandShades({required this.accent, required this.paper, required this.card, this.look});',
  '',
  '  final AisAccentShades accent;',
  '',
  '  /// What only this brand app has; null for a brand that has none.',
  `  final ${lookFields.length ? 'AisBrandLook' : 'Object'}? look;`,
  '',
  "  /// Lays over `colorSurfacePaper`.",
  '  final Color paper;',
  '',
  "  /// Lays over `colorSurfaceCard`.",
  '  final Color card;',
  '}',
  '',
  ...(shapeFields.length
    ? [
        '/// The corners and heights of one brand app (tokens.json, brand.*.shape).',
        '@immutable',
        'class AisBrandShape {',
        `  const AisBrandShape({${shapeFields.map((f) => `required this.${f}`).join(', ')}});`,
        '',
        ...shapeFields.map((f) => `  final double ${f};`),
        '}',
        '',
      ]
    : []),
  '/// A whole look of its own, both themes. Not a school accent.',
  '@immutable',
  'class AisBrand {',
  '  const AisBrand({required this.key, required this.name, required this.light, required this.dark, this.shape});',
  '',
  `  final ${shapeFields.length ? 'AisBrandShape' : 'Object'}? shape;`,
  '',
  '  final String key;',
  '  final String name;',
  '  final AisBrandShades light;',
  '  final AisBrandShades dark;',
  '',
  '  AisBrandShades of(Brightness brightness) => brightness == Brightness.dark ? dark : light;',
  '}',
  '',
  '/// The brands an app can wear instead of a school accent, contrast-checked in packages/tokens.',
  'abstract final class AisBrands {',
  ...brandKeys.map(
    (key) =>
      `  static const AisBrand ${key} = AisBrand(key: '${key}', name: '${tokens.brand[key].$name ?? key}', light: ${brandSide(key, 'light')}, dark: ${brandSide(key, 'dark')}, shape: ${shapeOf(key)});`,
  ),
  '}',
];

const withBrand = [
  '  /// These tokens in the look of [brand]: its accent and both surfaces.',
  '  AisTokens withBrand(AisBrandShades brand) => withAccent(brand.accent).copyWith(',
  '    colorSurfacePaper: brand.paper,',
  '    colorSurfaceCard: brand.card,',
  '  );',
];

// ------------------------------------------------------------------ mobile

const mobile = tokens.mobile ?? {};
const KNOWN_MOBILE = ['type', 'layout', 'radius', 'motion'];
const unknownMobile = doc(mobile).map(([k]) => k).filter((k) => !KNOWN_MOBILE.includes(k));
if (unknownMobile.length) fail(`mobile.${unknownMobile.join(', mobile.')} has no Dart emitter.`);

function mobileConstants(className, group, describe, render) {
  const lines = [`/// ${describe}`, `abstract final class ${className} {`];
  for (const [name, v] of flatten(mobile[group] ?? {})) {
    const [type, expr] = render(name, v, `mobile.${group}.${name}`);
    lines.push(`  static const ${type} ${name} = ${expr};`);
  }
  lines.push('}');
  return lines;
}

const mobileLines = [
  ...typeStyles('AisMobileType', mobile.type ?? {}, 'mobile.type', [
    "The phone's type scale (tokens.json, mobile.type). Larger than AisType,",
    'which is the console\'s: these are read at arm\'s length. Colour comes',
    'from the theme; the Devanagari fallback travels with every style.',
  ]),
  '',
  ...mobileConstants('AisMobileLayout', 'layout', "The phone's layout dimensions. `touchTarget` is 48, not the console's 44.", (n, v, w) => [
    'double',
    px(v, w),
  ]),
  '',
  ...mobileConstants('AisMobileRadius', 'radius', 'Corners only a phone has, under the same 22px ceiling.', (n, v, w) => ['double', px(v, w)]),
  '',
  ...mobileConstants('AisMobileMotion', 'motion', 'Durations only a phone animates. All skipped under reduced motion.', (n, v, w) => {
    if (v.endsWith('ms')) return ['Duration', ms(v, w)];
    if (v.startsWith('cubic-bezier')) return ['Curve', cubic(v, w)];
    return ['double', num(v)];
  }),
];

// ------------------------------------------------------------------ emit

const ctorArgs = fields.map((f) => `    required this.${f.name},`);
const decls = fields.map((f) => `  final ${f.type} ${f.name};`);
const copyParams = fields.map((f) => `    ${f.type}? ${f.name},`);
const copyBody = fields.map((f) => `      ${f.name}: ${f.name} ?? this.${f.name},`);
const lerpBody = fields.map((f) => `      ${f.name}: ${f.lerp(f.name, `other.${f.name}`)},`);

const lines = [
  '// Generated from packages/tokens/src/tokens.json by',
  '// packages/tokens/scripts/build-dart.mjs. Do not edit.',
  '// Run: pnpm --filter @ai-school/tokens build:dart',
  '//',
  '// ignore_for_file: lines_longer_than_80_chars',
  '',
  "import 'package:flutter/material.dart';",
  '',
  '/// The design tokens that change with the theme.',
  '///',
  '/// Read it with `AisTokens.of(context)`. A colour written into a widget',
  '/// instead is a bug: the console would never see it.',
  '@immutable',
  'class AisTokens extends ThemeExtension<AisTokens> {',
  '  const AisTokens({',
  ...ctorArgs,
  '  });',
  '',
  ...decls,
  '',
  '  /// The tokens in force for [context]. Throws if the theme was not built by',
  '  /// `aisTheme`, which is the point - a screen outside the design system',
  '  /// should fail in a test, not render in default Material blue.',
  '  static AisTokens of(BuildContext context) => Theme.of(context).extension<AisTokens>()!;',
  '',
  '  static const AisTokens light = AisTokens(',
  ...instance('light'),
  '  );',
  '',
  '  static const AisTokens dark = AisTokens(',
  ...instance('dark'),
  '  );',
  '',
  '  @override',
  '  AisTokens copyWith({',
  ...copyParams,
  '  }) {',
  '    return AisTokens(',
  ...copyBody,
  '    );',
  '  }',
  '',
  '  @override',
  '  AisTokens lerp(covariant ThemeExtension<AisTokens>? other, double t) {',
  '    if (other is! AisTokens) return this;',
  '    return AisTokens(',
  ...lerpBody,
  '    );',
  '  }',
  '',
  ...withAccent,
  '',
  ...withBrand,
  '}',
  '',
  ...accentLines,
  '',
  ...brandLines,
  '',
  '/// Font families. The first CSS family is the family; the other named ones',
  '/// are its fallbacks, which is how Hindi finds a face. The unquoted generics',
  '/// are a browser concept and are dropped.',
  'abstract final class AisFont {',
  ...doc(tokens.font).flatMap(([name, v]) => [
    `  static const String ${name} = '${family(v)}';`,
    `  static const List<String> ${name}Fallback = [${fallbacks(v).map((f) => `'${f}'`).join(', ')}];`,
  ]),
  '}',
  '',
  ...constants('AisWeight', 'weight', 'Font weights.', (n, v, w) => ['FontWeight', weight(v, w)]),
  '',
  ...typeStyles('AisType', tokens.type, 'type', [
    "Type styles - the console's scale. Size, weight, leading and tracking",
    'travel together; a widget that picks three of them is a bug. Colour',
    'comes from the theme. A phone screen reads AisMobileType instead.',
  ]),
  '',
  ...mobileLines,
  '',
  ...constants('AisRadius', 'radius', 'Corner radii, in logical pixels.', (n, v, w) => ['double', px(v, w)]),
  '',
  ...constants('AisSpace', 'space', 'Spacing, on a 4px grid.', (n, v, w) => ['double', px(v, w)]),
  '',
  ...constants('AisLayout', 'layout', 'Layout dimensions. `touchTarget` is the one a phone needs most.', (n, v, w) => [
    'double',
    px(v, w),
  ]),
  '',
  ...constants('AisMotion', 'motion', 'Durations, the one easing curve, and the press spring.', (n, v, w) => {
    if (v.endsWith('ms')) return ['Duration', ms(v, w)];
    if (v.startsWith('cubic-bezier')) return ['Curve', cubic(v, w)];
    return ['double', num(v)];
  }),
  '',
];

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, lines.join('\n'));

console.log(
  `  ${relative(ROOT, OUT).replaceAll('\\', '/')}  ${fields.length} themed tokens, ${darkOverrides.size} overridden in dark`,
);
