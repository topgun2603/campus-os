import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import { forwardRef } from 'react';
import { cn } from '../lib/cn.js';

/**
 * The button, shadcn-shaped and token-coloured.
 *
 * Every colour and radius here is a Tailwind name that theme.css points at a
 * design token, so this is the shadcn API over the product's own palette rather
 * than shadcn's default slate-and-zinc look.
 *
 * `variant` keeps the three the design system names - primary, secondary, and
 * one for sitting on ink - plus shadcn's ghost and link for the places a filled
 * button would be too loud. `destructive` is deliberately NOT a filled red: the
 * system rules it out because a red-filled button is the easiest one to hit by
 * accident, so the word does the warning and the colour only tints.
 */
const button = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold ' +
    'transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
    'focus-visible:ring-offset-1 focus-visible:ring-offset-background ' +
    'disabled:pointer-events-none disabled:opacity-50 ' +
    "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-[var(--ais-color-accent-indigo-deep)]',
        secondary:
          'bg-card text-foreground border border-border-strong hover:bg-muted',
        // On the ink surface. Lime, because on ink the action colour has to be
        // the one reserved for "a human still has to confirm this".
        onInk: 'bg-ai text-[var(--ais-color-text-primary)] hover:opacity-90',
        ghost: 'hover:bg-muted text-foreground',
        destructive:
          'bg-card text-destructive border border-destructive/30 hover:bg-destructive/10',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        // 20px radius pill, from the design system's button spec.
        default: 'h-9 rounded-pill px-4 text-[12.5px]',
        sm: 'h-8 rounded-pill px-3 text-[11px]',
        // The mobile minimum. A whole row is the hit target on a phone.
        lg: 'h-11 rounded-pill px-6 text-[13px]',
        icon: 'size-9 rounded-full',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof button> {
  /** Render as the child element, so a link can look like a button. */
  asChild?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type = 'button', ...props }, ref) => {
    const Component = asChild ? Slot : 'button';
    return (
      <Component
        ref={ref}
        // Explicit, because a bare <button> inside a form defaults to submit
        // and a "Cancel" that submits the form is a bug found by users.
        {...(asChild ? {} : { type })}
        className={cn(button({ variant, size }), className)}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { button as buttonVariants };
