import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';

/**
 * shadcn/ui Button on the market brand. Pill corners; `default` is the
 * terracotta that buys, `ink` the quiet black of a well-made shop, and `cta`
 * the brass that only appears on the ink band, carrying its own dark ink.
 */
export const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-button font-semibold tracking-[-0.005em] outline-none focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/45 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-[0_10px_24px_-12px_color-mix(in_srgb,var(--primary)_80%,transparent)] hover:bg-deep',
        ink: 'bg-ink text-white hover:bg-[color-mix(in_oklab,var(--ink)_86%,white)]',
        cta: 'bg-cta text-cta-foreground hover:brightness-[1.05]',
        outline: 'border border-input bg-card text-foreground hover:border-foreground/40 hover:bg-muted',
        secondary: 'bg-muted text-foreground hover:bg-[color-mix(in_oklab,var(--ink)_9%,var(--background))]',
        ghost: 'text-foreground hover:bg-muted',
        onBand: 'border border-white/20 bg-white/8 text-white hover:bg-white/15',
        link: 'h-auto rounded-none px-0 text-primary underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-9 px-4 text-[13px] [&_svg]:size-4',
        default: 'h-11 px-5 text-[15px] [&_svg]:size-[18px]',
        lg: 'h-13 px-7 text-[15px] [&_svg]:size-5',
        icon: 'size-11 [&_svg]:size-5',
        iconSm: 'size-9 [&_svg]:size-4',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button';
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
