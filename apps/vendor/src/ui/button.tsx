import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';

/**
 * shadcn/ui Button on the vendor brand: crisp 14px corners (shape.button), an
 * electric-violet primary with a hairline highlight on its top edge, the mint
 * `cta` that always carries its own dark ink, and a night `ink` button for
 * the band. Colours fade; nothing moves through CSS.
 */
export const buttonVariants = cva(
  'relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-button font-semibold tracking-[-0.005em] transition-[color,background-color,border-color,box-shadow,opacity] outline-none focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-55 aria-disabled:pointer-events-none aria-disabled:opacity-55 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_1px_2px_rgb(23_12_51/0.18),0_8px_20px_-8px_color-mix(in_srgb,var(--primary)_70%,transparent)] hover:bg-deep',
        cta: 'bg-cta text-cta-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.45),0_10px_26px_-10px_color-mix(in_srgb,var(--cta)_90%,transparent)] hover:brightness-[1.04]',
        ink: 'bg-ink text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_8px_20px_-10px_rgb(23_12_51/0.6)] hover:bg-deep',
        outline: 'border border-input bg-card text-foreground shadow-[0_1px_2px_rgb(23_12_51/0.06)] hover:border-primary/40 hover:bg-accent/60',
        secondary: 'bg-accent text-accent-foreground hover:bg-accent/70',
        ghost: 'text-foreground hover:bg-accent/70 hover:text-accent-foreground',
        glass: 'border border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/16',
        danger: 'border border-destructive/30 bg-card text-destructive hover:bg-destructive/[0.06]',
        link: 'h-auto rounded-none px-0 text-primary underline-offset-4 hover:underline',
      },
      size: {
        xs: 'h-8 rounded-[10px] px-3 text-[13px] [&_svg]:size-3.5',
        sm: 'h-9 px-3.5 text-sm [&_svg]:size-4',
        default: 'h-11 px-5 text-[15px] [&_svg]:size-[18px]',
        lg: 'h-12 px-6 text-base [&_svg]:size-5',
        xl: 'h-14 px-7 text-[17px] [&_svg]:size-5',
        icon: 'size-10 [&_svg]:size-[18px]',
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
