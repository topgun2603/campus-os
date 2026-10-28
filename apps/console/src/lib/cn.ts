import { clsx } from 'clsx';
import type { ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';
import type { DefaultThemeGroupIds } from 'tailwind-merge';

/**
 * Every custom scale theme.css adds, keyed by its Tailwind theme namespace.
 *
 * The key is the namespace exactly as theme.css spells it - `--radius-card`
 * is `radius`, `--shadow-raised` is `shadow` - which is also the name
 * tailwind-merge gives the same scale in its own config. So this object goes
 * into `extend.theme` as it stands, and tailwind-merge applies each list to
 * every class group that reads that scale: `radius` covers `rounded-*` and
 * all its sides and corners at once, rather than one class group per side.
 *
 * The `satisfies` clause holds the keys to tailwind-merge's own scale names,
 * so a misspelt namespace is a type error rather than a list nothing reads.
 *
 * Exported because a test parses theme.css and checks this against it, both
 * ways. Runtime import of the stylesheet is not an option - cn() runs in Node
 * under the tests, where a `.css` import does not resolve - so this stays a
 * list, and the test is what stops it from drifting. Add a step to the theme
 * without adding it here and cn() goes back to guessing which group the class
 * belongs to - silently, which is the whole problem.
 *
 * Colours and font families are absent on purpose. tailwind-merge accepts
 * any name on those two scales already, so ours are recognised without help.
 */
export const THEME_SCALES = {
  /*
   * Type steps. Unknown, tailwind-merge filed text-body under text COLOUR,
   * so `text-primary-foreground text-body` kept only the size - every primary
   * button from src/ui lost its label colour (S1-WEB-32).
   */
  text: ['page-title', 'metric', 'card-title', 'row-title', 'body', 'meta', 'label'],
  /*
   * Unknown, a radius belonged to no group at all, so `rounded-card
   * rounded-pill` kept both and the order Tailwind emits them decided the
   * corner. Every override worked by luck.
   */
  radius: ['chip', 'inner', 'card', 'pill', 'section'],
  /*
   * The worst of them. Unknown, shadow-raised was filed as a shadow COLOUR,
   * so beside a real shadow colour one of the two was dropped, and two
   * elevations on one element were resolved for the wrong reason.
   */
  shadow: ['card', 'raised', 'modal'],
  tracking: ['page-title', 'metric', 'card-title', 'row-title', 'label'],
  ease: ['press'],
  // Re-pointed at the type scale's weight in theme.css (S4-WEB-20).
  'font-weight': ['extrabold', 'black'],
} as const satisfies Partial<Record<DefaultThemeGroupIds, readonly string[]>>;

/** The type steps on their own - the scale most callers mean. */
export const TYPE_STEPS = THEME_SCALES.text;

/*
 * tailwind-merge, taught our scales.
 *
 * It removes a class when a later one conflicts with it, and it decides what
 * conflicts by grouping. It knows Tailwind's own scales - text-sm, rounded-lg,
 * shadow-md - but ours come from the @theme block in theme.css, and a name it
 * does not know is either filed in the wrong group or in none. Both are
 * wrong: the first drops a class that should have stayed, the second keeps
 * one that should have gone.
 */
const twMerge = extendTailwindMerge({
  extend: {
    // Every scale above, as it stands - a scale added there is taught here
    // with no second edit to forget.
    theme: Object.fromEntries(
      Object.entries(THEME_SCALES).map(([scale, names]) => [scale, [...names]]),
    ),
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
