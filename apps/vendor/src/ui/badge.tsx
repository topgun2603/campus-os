import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';

/**
 * shadcn/ui Badge, with the tones a seller's statuses need: violet for what
 * is ours to do, mint for money that has arrived, amber for waiting, rose for
 * refused. Each tone is a tint with its own ink at 4.5:1 or better.
 */
export const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors [&_svg]:size-3.5 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        violet: 'border-primary/15 bg-accent text-accent-foreground',
        mint: 'border-highlight-foreground/15 bg-highlight text-highlight-foreground',
        amber: 'border-warning/20 bg-[color-mix(in_oklab,var(--warning)_12%,white)] text-[color-mix(in_oklab,var(--warning)_78%,black)]',
        rose: 'border-destructive/20 bg-destructive/[0.07] text-destructive',
        sky: 'border-cover4/20 bg-[color-mix(in_oklab,var(--cover4-from)_10%,white)] text-cover4',
        neutral: 'border-border bg-muted text-muted-foreground',
        outline: 'border-border bg-card text-foreground',
        onHero: 'border-white/20 bg-white/10 text-on-hero backdrop-blur-sm',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export function Badge({ className, variant, asChild = false, ...props }: ComponentProps<'span'> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'span';
  return <Comp data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

/** A status chip with its dot: the dot carries the colour, so it reads in a dense table. */
export function StatusDot({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('size-1.5 rounded-full bg-current', className)} />;
}
