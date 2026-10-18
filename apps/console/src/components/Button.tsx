import { AnimatePresence, motion } from 'framer-motion';
import { tokens } from '@ai-school/tokens';
import type { ReactNode } from 'react';

/*
 * The press, from the tokens rather than from here.
 *
 * Framer needs numbers, not CSS custom properties, so this is one of the
 * places the design system's own note allows reaching for the TypeScript
 * export: "where CSS cannot go". The values are still written down once, and
 * the Flutter apps read the same three.
 */
const PRESS = {
  whileTap: { scale: Number(tokens.motion.pressScale) },
  transition: {
    type: 'spring' as const,
    stiffness: Number(tokens.motion.pressStiffness),
    damping: Number(tokens.motion.pressDamping),
  },
};

/**
 * From the design system:
 *
 *   "BUTTONS · 20px radius pill … Confirmed actions become their own done
 *    state in place — no toasts. Destructive actions are secondary, never
 *    red-filled."
 *
 * Both of those are enforced here rather than left to each screen.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'onInk';

export interface ButtonProps {
  children: ReactNode;
  variant?: ButtonVariant;
  /**
   * Deleting, voiding, removing.
   *
   * Forces the secondary treatment: a red-filled button is the easiest one to
   * hit by accident and the design system rules it out. The word does the
   * warning, not the colour.
   */
  destructive?: boolean;
  /**
   * The action has been carried out.
   *
   * The button becomes its own confirmation in place. There is no toast in
   * this product: a message that appears somewhere else and then leaves takes
   * the answer with it, and on a phone in a corridor it is simply missed.
   */
  done?: boolean;
  /** What the done state says. Kept short — it replaces the label. */
  doneLabel?: string;
  disabled?: boolean;
  type?: 'button' | 'submit';
  /*
   * `| undefined` explicitly, because exactOptionalPropertyTypes is on: a
   * caller forwarding an optional handler should not have to build the props
   * object conditionally just to say "there may not be one".
   */
  onClick?: (() => void) | undefined;
}

export function Button({
  children,
  variant = 'primary',
  destructive = false,
  done = false,
  doneLabel = 'Done',
  disabled = false,
  type = 'button',
  onClick,
}: ButtonProps) {
  // Not a separate variant a caller could bypass: destructive resolves to
  // secondary before anything else looks at it.
  const resolved: ButtonVariant = destructive ? 'secondary' : variant;

  return (
    <motion.button
      type={type}
      className={[
        'btn',
        `btn--${resolved}`,
        done ? 'btn--done' : '',
        destructive ? 'btn--destructive' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      disabled={disabled || done}
      data-done={done ? 'true' : undefined}
      onClick={onClick}
      // Motion is on the press, not on arrival: a button that animates itself
      // into existence delays the person who came to press it. A button that
      // cannot be pressed does not answer to a press either.
      {...(disabled || done ? {} : { whileTap: PRESS.whileTap })}
      transition={PRESS.transition}
    >
      {/*
        The label and the confirmation occupy the same place, so the button
        does not resize under the cursor when it changes.
      */}
      <AnimatePresence initial={false} mode="wait">
        <motion.span
          key={done ? 'done' : 'idle'}
          className="btn-label"
          initial={{ opacity: 0, y: done ? 6 : -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: done ? -6 : 6 }}
          transition={{ duration: 0.16 }}
        >
          {done ? `${doneLabel} ✓` : children}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}
