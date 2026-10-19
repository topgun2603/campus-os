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
 * Not emitted yet: the school accents (`accent` at the root). They repaint the
 * console through an attribute on <html>; on a phone they arrive with the
 * school's branding, and until then the base indigo is the accent.
 *
 * Run: pnpm --filter @ai-school/tokens build:dart
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const PKG = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(PKG, '..', '..');
const OUT = join(ROOT, 'apps', 'mobile', 'lib', 'src', 'theme', 'ais_tokens.dart');
const tokens = JSON.parse(readFileSync(join(PKG, 'src', 'tokens.json'), 'utf8'));

/** The groups whose values differ between light and dark. */
const THEMED_COLOR = ['color', 'module', 'pill', 'state'];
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
const unthemed = doc(dark).map(([k]) => k).filter((k) => !THEMED_COLOR.includes(k) && k !== THEMED_SHADOW);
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

function typeStyles() {
  const lines = [
    '/// Type styles. Size, weight, leading and tracking travel together - a',
    '/// widget that picks three of them is a bug. Colour comes from the theme.',
    'abstract final class AisType {',
  ];
  for (const [name, style] of doc(tokens.type)) {
    const size = Number(px(style.size, `type.${name}.size`));
    // em tracking is relative to the size; Flutter wants logical pixels.
    const tracking = style.tracking.endsWith('em')
      ? num(Number((parseFloat(style.tracking) * size).toFixed(3)))
      : px(style.tracking, `type.${name}.tracking`);
    const fam = name === 'sectionLabel' ? 'AisFont.mono' : 'AisFont.sans';
    lines.push(
      `  static const TextStyle ${name} = TextStyle(fontFamily: ${fam}, fontSize: ${num(size)}, fontWeight: ${weight(style.weight, `type.${name}.weight`)}, height: ${num(style.leading)}, letterSpacing: ${tracking});`,
    );
  }
  lines.push('}');
  return lines;
}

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
  '}',
  '',
  '/// Font families. Only the first CSS family survives; the generic fallbacks',
  '/// are a browser concept.',
  'abstract final class AisFont {',
  ...doc(tokens.font).map(([name, v]) => `  static const String ${name} = '${family(v)}';`),
  '}',
  '',
  ...constants('AisWeight', 'weight', 'Font weights.', (n, v, w) => ['FontWeight', weight(v, w)]),
  '',
  ...typeStyles(),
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
