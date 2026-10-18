import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn.js';

/**
 * The record surface, and the ink one beside it.
 *
 * `card` is every ordinary record. `ink` is the deep indigo the tokens reserve
 * for what is NOT an ordinary record - live telemetry, AI output, platform-side
 * panels - which is the product's most recognisable surface and the reason this
 * is not just shadcn's Card with a different border colour.
 */
const card = cva('rounded-card border transition-shadow', {
  variants: {
    surface: {
      default: 'bg-card text-card-foreground border-border shadow-card',
      raised: 'bg-card text-card-foreground border-border shadow-raised',
      ink: 'bg-ink text-ink-foreground border-[var(--ais-color-border-on-ink)] shadow-raised',
      // No border and no shadow: for grouping inside a card that already has
      // both, where a second frame reads as a box in a box.
      plain: 'bg-transparent border-transparent',
    },
    pad: {
      none: '',
      sm: 'p-[var(--ais-space-base)]',
      default: 'p-[var(--ais-space-loose)]',
      lg: 'p-[var(--ais-space-section)]',
    },
  },
  defaultVariants: { surface: 'default', pad: 'default' },
});

export interface CardProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof card> {}

export function Card({ className, surface, pad, ...props }: CardProps): React.ReactElement {
  return <div className={cn(card({ surface, pad }), className)} {...props} />;
}

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.ReactElement {
  return <div className={cn('flex items-start justify-between gap-4 pb-3', className)} {...props} />;
}

/** The design system's card title — `type.cardTitle`, whatever it is worth today. */
export function CardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>): React.ReactElement {
  return <h2 className={cn('text-card-title font-bold tracking-card-title m-0', className)} {...props} />;
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>): React.ReactElement {
  return <p className={cn('text-meta text-muted-foreground m-0', className)} {...props} />;
}

/**
 * The section label above a group: `type.sectionLabel`, upper case and wide.
 *
 * On ink it goes lime, because that is where the label sits on the panels the
 * tokens reserve lime for - and the same component is used for both.
 */
export function SectionLabel({
  className,
  onInk = false,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { onInk?: boolean }): React.ReactElement {
  return (
    <span
      className={cn(
        'text-label font-bold uppercase tracking-label',
        onInk ? 'text-ai' : 'text-[var(--ais-color-text-faint)]',
        className,
      )}
      {...props}
    />
  );
}
