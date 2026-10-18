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
  'inline-flex items-center rounded-pill px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap',
  {
    variants: {
      tone: {
        paid: 'bg-[var(--ais-pill-paid-bg)] text-[var(--ais-pill-paid-ink)]',
        pending: 'bg-[var(--ais-pill-pending-bg)] text-[var(--ais-pill-pending-ink)]',
        highRisk: 'bg-[var(--ais-pill-high-risk-bg)] text-[var(--ais-pill-high-risk-ink)]',
        selected: 'bg-[var(--ais-pill-selected-bg)] text-[var(--ais-pill-selected-ink)]',
        read: 'bg-[var(--ais-pill-read-bg)] text-[var(--ais-pill-read-ink)]',
        skipped: 'bg-[var(--ais-pill-skipped-bg)] text-[var(--ais-pill-skipped-ink)]',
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
const moduleTint = cva('inline-flex items-center rounded-chip px-2 py-1 text-[11px] font-semibold', {
  variants: {
    module: {
      academics: 'bg-[var(--ais-module-academics-bg)] text-[var(--ais-module-academics-ink)]',
      exams: 'bg-[var(--ais-module-exams-bg)] text-[var(--ais-module-exams-ink)]',
      finance: 'bg-[var(--ais-module-finance-bg)] text-[var(--ais-module-finance-ink)]',
      operations: 'bg-[var(--ais-module-operations-bg)] text-[var(--ais-module-operations-ink)]',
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
