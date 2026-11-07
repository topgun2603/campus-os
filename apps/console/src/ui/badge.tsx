import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn.js';

/**
 * Status pills.
 *
 * The tones are the design system's own, each a tint background with a
 * full-strength ink of the same hue - and each one already a pair of tokens,
 * so this component holds no colours of its own. Inventing a seventh tone
 * means adding it to tokens.json, which is the point.
 *
 * The rule the system states and this cannot enforce: only an unusual status
 * gets a badge. Nineteen hundred rows each saying "enrolled" hides the one
 * that says "suspended".
 */
const badge = cva(
  'inline-flex items-center rounded-pill px-2.5 py-0.5 text-meta font-semibold whitespace-nowrap',
  {
    variants: {
      tone: {
        paid: 'bg-[var(--cos-pill-paid-bg)] text-[var(--cos-pill-paid-ink)]',
        pending: 'bg-[var(--cos-pill-pending-bg)] text-[var(--cos-pill-pending-ink)]',
        highRisk: 'bg-[var(--cos-pill-high-risk-bg)] text-[var(--cos-pill-high-risk-ink)]',
        selected: 'bg-[var(--cos-pill-selected-bg)] text-[var(--cos-pill-selected-ink)]',
        read: 'bg-[var(--cos-pill-read-bg)] text-[var(--cos-pill-read-ink)]',
        skipped: 'bg-[var(--cos-pill-skipped-bg)] text-[var(--cos-pill-skipped-ink)]',
      },
    },
    defaultVariants: { tone: 'skipped' },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badge> {}

export function Badge({ className, tone, ...props }: BadgeProps): React.ReactElement {
  return <span className={cn(badge({ tone }), className)} data-tone={tone} {...props} />;
}

/**
 * A module tint, for wayfinding.
 *
 * Four hues, each a background and a matching ink: academics, exams, finance,
 * operations. Used on tiles and chips that say which part of the school a
 * thing belongs to.
 */
const moduleTint = cva('inline-flex items-center rounded-chip px-2 py-1 text-meta font-semibold', {
  variants: {
    module: {
      academics: 'bg-[var(--cos-module-academics-bg)] text-[var(--cos-module-academics-ink)]',
      exams: 'bg-[var(--cos-module-exams-bg)] text-[var(--cos-module-exams-ink)]',
      finance: 'bg-[var(--cos-module-finance-bg)] text-[var(--cos-module-finance-ink)]',
      operations: 'bg-[var(--cos-module-operations-bg)] text-[var(--cos-module-operations-ink)]',
    },
  },
  defaultVariants: { module: 'academics' },
});

export function ModuleTag({
  className,
  module,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof moduleTint>): React.ReactElement {
  return <span className={cn(moduleTint({ module }), className)} {...props} />;
}
