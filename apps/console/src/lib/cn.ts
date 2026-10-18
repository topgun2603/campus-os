import { clsx } from 'clsx';
import type { ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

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
