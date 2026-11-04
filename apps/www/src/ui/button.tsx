import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';

/**
 * shadcn/ui Button on the world's colours: `cta` is the one thing to press and
 * carries its own dark ink, `glass` sits on a dark hero. Colours fade; nothing
 * moves through CSS.
 */
export const buttonVariants = cva(
  'relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold tracking-[-0.01em] transition-[color,background-color,border-color,box-shadow,opacity] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        cta: 'bg-cta text-cta-foreground hover:brightness-[1.06]',
        primary: 'bg-primary text-white hover:bg-deep',
        ink: 'bg-ink text-white hover:bg-deep',
        outline: 'border border-ink/20 bg-transparent text-ink hover:bg-ink/5',
        glass: 'border border-white/25 bg-white/10 text-white backdrop-blur-md hover:bg-white/20',
      },
      size: {
        sm: 'h-9 px-4 text-sm [&_svg]:size-4',
        default: 'h-11 px-5 text-[15px] [&_svg]:size-[18px]',
        lg: 'h-14 px-7 text-[17px] [&_svg]:size-5',
      },
    },
    defaultVariants: { variant: 'cta', size: 'default' },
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
