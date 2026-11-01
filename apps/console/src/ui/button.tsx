import { Slot } from '@radix-ui/react-slot';
import { AnimatePresence, motion } from 'framer-motion';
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
    'outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
    'focus-visible:ring-offset-1 focus-visible:ring-offset-background ' +
    // A press, acknowledged. Three percent inwards is the smallest amount that
    // is unmistakably felt and the largest that does not move the label under
    // the finger, and both the amount and the curve are tokens rather than
    // numbers typed here - the Flutter apps read the same two values.
    //
    // Reduced motion is honoured in one place for CSS, the single
    // prefers-reduced-motion block in styles.css, which is the counterpart to
    // MotionConfig reducedMotion="user" in main.tsx for Framer. A rule of its
    // own here would be a third place, and a third place is how a product ends
    // up animating for somebody who asked it not to.
    'transition-[background-color,color,box-shadow,transform] ' +
    'duration-[var(--ais-motion-fast)] ease-press ' +
    'active:[transform:scale(var(--ais-motion-press-scale))] ' +
    // Nothing answers a press it cannot accept.
    'disabled:pointer-events-none disabled:opacity-50 disabled:active:[transform:none] ' +
    "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /*
         * The one filled control on a screen, and the only one that carries a
         * shadow. Depth is a hierarchy - if every button is raised then none
         * of them is - so the primary sits a level above the card it is on and
         * everything else sits flat on it.
         */
        default:
          'bg-primary text-primary-foreground shadow-card ' +
          'hover:bg-[var(--ais-color-accent-indigo-deep)] hover:shadow-raised ' +
          'active:shadow-card',
        secondary:
          'bg-card text-foreground border border-border-strong hover:bg-muted',
        /*
         * On the ink surface. Lime, because on ink the action colour has to be
         * the one reserved for "a human still has to confirm this".
         *
         * The label is the ink surface itself, not text.primary. text.primary
         * flips to near-white in the dark theme, and near-white on lime is
         * 1.06:1 - which is to say the label on the AI-proposal button, the one
         * place in the product where a human confirms what a model suggested,
         * was invisible after four o'clock. Lime does not change between
         * themes, so its label must not either; the ink surface is dark in both
         * and sits at 8.7:1 and 9.8:1 on it.
         */
        onInk: 'bg-ai text-[var(--ais-color-surface-ink)] hover:opacity-90',
        ghost: 'hover:bg-muted text-foreground',
        destructive:
          'bg-card text-destructive border border-destructive/30 hover:bg-destructive/10',
        link: 'text-primary underline-offset-4 hover:underline',
        /*
         * A row's second action (S4-WEB-20): outlined in the action colour,
         * the reference's "View results". Never the row's first action - the
         * whole row is that - so it is quieter than secondary is on a form.
         */
        outline: 'bg-card text-primary border border-primary/40 hover:border-primary hover:bg-accent',
      },
      size: {
        // 20px radius pill, from the design system's button spec.
        default: 'h-9 rounded-pill px-4 text-body',
        sm: 'h-8 rounded-pill px-3 text-meta',
        // The mobile minimum. A whole row is the hit target on a phone.
        lg: 'h-11 rounded-pill px-6 text-body',
        icon: 'size-9 rounded-full',
        // Inside a table row: the row's own height decides, not the button's.
        xs: 'h-7 rounded-chip px-2.5 text-meta [&_svg]:size-3.5',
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
  /**
   * The action has been carried out.
   *
   * "Confirmed actions become their own done state in place — no toasts."
   * There is no toast in this product: a message that appears somewhere else
   * and then leaves takes the answer with it, and on a phone in a corridor it
   * is simply missed. So the button says it, where the press happened.
   *
   * Absent on most buttons, and then this renders exactly as it always did.
   */
  done?: boolean;
  /** What the done state says. Short — it replaces the label. */
  doneLabel?: string;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant, size, asChild = false, type = 'button', done, doneLabel, children, ...props },
    ref,
  ) => {
    const Component = asChild ? Slot : 'button';
    const confirms = done !== undefined;
    return (
      <Component
        ref={ref}
        // Explicit, because a bare <button> inside a form defaults to submit
        // and a "Cancel" that submits the form is a bug found by users.
        {...(asChild ? {} : { type })}
        className={cn(button({ variant, size }), className)}
        // Which of the variants, as data: a test that counts the primaries on a
        // screen reads this rather than a class list Tailwind may reorder.
        data-variant={variant ?? 'default'}
        {...(confirms
          ? { disabled: props.disabled || done, 'data-done': done ? 'true' : undefined }
          : {})}
        {...props}
      >
        {confirms ? (
          /*
            The label and the confirmation occupy the same place, so the button
            does not resize under the cursor when it changes. Framer, like
            everything else that moves here, so the one MotionConfig in main.tsx
            stills it for anybody who asked for less movement.
          */
          <AnimatePresence initial={false} mode="wait">
            <motion.span
              key={done ? 'done' : 'idle'}
              initial={{ opacity: 0, y: done ? 6 : -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: done ? -6 : 6 }}
              transition={{ duration: 0.16 }}
            >
              {done ? `${doneLabel ?? 'Done'} ✓` : children}
            </motion.span>
          </AnimatePresence>
        ) : (
          children
        )}
      </Component>
    );
  },
);
Button.displayName = 'Button';

export { button as buttonVariants };
