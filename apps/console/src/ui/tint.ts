import { cva } from 'class-variance-authority';

/**
 * The six tints of the reference look (S4-WEB-20), as cva variants.
 *
 * Names only. The values are `tint.*` in packages/tokens, emitted as
 * `--cos-tint-<name>-bg | -ink | -solid | -on-rail` with dark overrides, so a
 * component asks for a tint by name and never holds a colour. Each recipe
 * below is a whole class string per tint, written out rather than built from a
 * template, because Tailwind finds classes by reading the source: a class
 * assembled at run time is a class that was never generated.
 */
export const TINTS = ['blue', 'green', 'amber', 'purple', 'rose', 'teal'] as const;
export type Tint = (typeof TINTS)[number];

/**
 * Sets `--rail-hue` to the tint's rail colour: the nav rail's per-section
 * icon (S4-WEB-20). A custom property rather than a text colour, because the
 * rail's own CSS decides when to use it - not on the current section's pill.
 */
export const tintRail = cva('', {
  variants: {
    tint: {
      blue: '[--rail-hue:var(--cos-tint-blue-on-rail)]',
      green: '[--rail-hue:var(--cos-tint-green-on-rail)]',
      amber: '[--rail-hue:var(--cos-tint-amber-on-rail)]',
      purple: '[--rail-hue:var(--cos-tint-purple-on-rail)]',
      rose: '[--rail-hue:var(--cos-tint-rose-on-rail)]',
      teal: '[--rail-hue:var(--cos-tint-teal-on-rail)]',
    },
  },
  defaultVariants: { tint: 'blue' },
});

/** A soft wash with its own ink: a notice, a date chip, a stat card's corner. */
export const tintWash = cva('', {
  variants: {
    tint: {
      blue: 'bg-[var(--cos-tint-blue-bg)] text-[var(--cos-tint-blue-ink)]',
      green: 'bg-[var(--cos-tint-green-bg)] text-[var(--cos-tint-green-ink)]',
      amber: 'bg-[var(--cos-tint-amber-bg)] text-[var(--cos-tint-amber-ink)]',
      purple: 'bg-[var(--cos-tint-purple-bg)] text-[var(--cos-tint-purple-ink)]',
      rose: 'bg-[var(--cos-tint-rose-bg)] text-[var(--cos-tint-rose-ink)]',
      teal: 'bg-[var(--cos-tint-teal-bg)] text-[var(--cos-tint-teal-ink)]',
    },
  },
  defaultVariants: { tint: 'blue' },
});

/** The solid fill with a white glyph: an icon tile, a "New" pill, a legend swatch, a bar. */
export const tintSolid = cva('text-[var(--cos-color-text-on-ink)]', {
  variants: {
    tint: {
      blue: 'bg-[var(--cos-tint-blue-solid)]',
      green: 'bg-[var(--cos-tint-green-solid)]',
      amber: 'bg-[var(--cos-tint-amber-solid)]',
      purple: 'bg-[var(--cos-tint-purple-solid)]',
      rose: 'bg-[var(--cos-tint-rose-solid)]',
      teal: 'bg-[var(--cos-tint-teal-solid)]',
    },
  },
  defaultVariants: { tint: 'blue' },
});

/** The ink alone, for a title on a wash. */
export const tintInk = cva('', {
  variants: {
    tint: {
      blue: 'text-[var(--cos-tint-blue-ink)]',
      green: 'text-[var(--cos-tint-green-ink)]',
      amber: 'text-[var(--cos-tint-amber-ink)]',
      purple: 'text-[var(--cos-tint-purple-ink)]',
      rose: 'text-[var(--cos-tint-rose-ink)]',
      teal: 'text-[var(--cos-tint-teal-ink)]',
    },
  },
  defaultVariants: { tint: 'blue' },
});

/** A stroke in the solid colour: a donut segment, a ring. */
export const tintStroke = cva('fill-none', {
  variants: {
    tint: {
      blue: 'stroke-[var(--cos-tint-blue-solid)]',
      green: 'stroke-[var(--cos-tint-green-solid)]',
      amber: 'stroke-[var(--cos-tint-amber-solid)]',
      purple: 'stroke-[var(--cos-tint-purple-solid)]',
      rose: 'stroke-[var(--cos-tint-rose-solid)]',
      teal: 'stroke-[var(--cos-tint-teal-solid)]',
    },
  },
  defaultVariants: { tint: 'blue' },
});

/**
 * A card washed in a tint from its top-left corner into the card colour, with
 * a border of the tint faded into the hairline. The stat card's frame.
 */
export const tintCard = cva('', {
  variants: {
    tint: {
      blue: 'bg-[linear-gradient(135deg,var(--cos-tint-blue-bg)_0%,var(--cos-color-surface-card)_80%)] border-[color-mix(in_srgb,var(--cos-tint-blue-solid)_20%,var(--cos-color-border-hairline))]',
      green: 'bg-[linear-gradient(135deg,var(--cos-tint-green-bg)_0%,var(--cos-color-surface-card)_80%)] border-[color-mix(in_srgb,var(--cos-tint-green-solid)_20%,var(--cos-color-border-hairline))]',
      amber: 'bg-[linear-gradient(135deg,var(--cos-tint-amber-bg)_0%,var(--cos-color-surface-card)_80%)] border-[color-mix(in_srgb,var(--cos-tint-amber-solid)_20%,var(--cos-color-border-hairline))]',
      purple: 'bg-[linear-gradient(135deg,var(--cos-tint-purple-bg)_0%,var(--cos-color-surface-card)_80%)] border-[color-mix(in_srgb,var(--cos-tint-purple-solid)_20%,var(--cos-color-border-hairline))]',
      rose: 'bg-[linear-gradient(135deg,var(--cos-tint-rose-bg)_0%,var(--cos-color-surface-card)_80%)] border-[color-mix(in_srgb,var(--cos-tint-rose-solid)_20%,var(--cos-color-border-hairline))]',
      teal: 'bg-[linear-gradient(135deg,var(--cos-tint-teal-bg)_0%,var(--cos-color-surface-card)_80%)] border-[color-mix(in_srgb,var(--cos-tint-teal-solid)_20%,var(--cos-color-border-hairline))]',
    },
  },
  defaultVariants: { tint: 'blue' },
});

/** A notice row: the wash, plus a border of the tint faded to nothing. */
export const tintEdge = cva('', {
  variants: {
    tint: {
      blue: 'border-[color-mix(in_srgb,var(--cos-tint-blue-solid)_24%,transparent)]',
      green: 'border-[color-mix(in_srgb,var(--cos-tint-green-solid)_24%,transparent)]',
      amber: 'border-[color-mix(in_srgb,var(--cos-tint-amber-solid)_24%,transparent)]',
      purple: 'border-[color-mix(in_srgb,var(--cos-tint-purple-solid)_24%,transparent)]',
      rose: 'border-[color-mix(in_srgb,var(--cos-tint-rose-solid)_24%,transparent)]',
      teal: 'border-[color-mix(in_srgb,var(--cos-tint-teal-solid)_24%,transparent)]',
    },
  },
  defaultVariants: { tint: 'blue' },
});
