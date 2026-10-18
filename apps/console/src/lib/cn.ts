import { clsx } from 'clsx';
import type { ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * The design system's type steps, as Tailwind utility suffixes.
 *
 * Exported because a test checks this list against theme.css. Add a step to
 * the theme without adding it here and cn() will start dropping colours on any
 * element that carries the new size - silently, which is the whole problem.
 */
export const TYPE_STEPS = [
  'page-title',
  'metric',
  'card-title',
  'row-title',
  'body',
  'meta',
  'label',
] as const;

/*
 * tailwind-merge, taught which of our `text-*` classes are sizes.
 *
 * It removes a class when a later one conflicts with it, and it decides what
 * conflicts by grouping. It knows Tailwind's own sizes - text-sm, text-lg -
 * but ours come from the @theme block in theme.css, so out of the box it
 * files text-body under text COLOUR. An element carrying
 * `text-primary-foreground text-body` then keeps only `text-body`, and the
 * colour is gone.
 *
 * That was every primary button from src/ui: its label colour dropped, the
 * text rendering near 2.4:1 on its own fill. And every input, which lost its
 * size and fell back to the browser's. The sign-in redesign found it by
 * having to name the colour in its own stylesheet to get a readable button -
 * the workaround this exists so that no other screen needs.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: [...TYPE_STEPS] }],
    },
  },
});

/**
 * Joins class names and lets the last one win.
 *
 * `clsx` handles the conditionals; `twMerge` resolves the conflicts. Without
 * the second, a component whose base class says `px-4` and whose caller passes
 * `px-2` renders with both, and which one applies depends on the order Tailwind
 * happened to emit them in - so a prop that looks like an override silently
 * does nothing on some builds and works on others.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
