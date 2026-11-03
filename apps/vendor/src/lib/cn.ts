import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * shadcn's class joiner, taught this site's theme names so a `rounded-card`
 * passed in overrides a component's `rounded-control` instead of both landing.
 */
const merge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ['card', 'sheet', 'control', 'cover', 'button', 'nav'],
      shadow: ['card', 'soft', 'glow'],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}
