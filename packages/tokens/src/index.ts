/**
 * Typed access to the Campus OS design tokens.
 *
 * Prefer the generated CSS custom properties in a component's stylesheet. Reach
 * for these values in TypeScript only where CSS cannot go: a canvas drawing, an
 * SVG chart series, a value passed to a charting library.
 */
import tokens from './tokens.json' with { type: 'json' };

export { tokens };
export type Tokens = typeof tokens;

/** Module tints, in the order the design system uses them for wayfinding. */
export const moduleOrder = ['academics', 'exams', 'finance', 'operations'] as const;
export type ModuleKey = (typeof moduleOrder)[number];

/** Status pill styles, keyed by the state they represent. */
export type PillKey = keyof Omit<Tokens['pill'], `$${string}`>;

/**
 * The five states every screen ships.
 *
 * Named as a union so a screen cannot claim a sixth: an unhandled state is a
 * screen that improvises in front of a school.
 */
export const stateOrder = ['loading', 'empty', 'offline', 'error', 'noPermission'] as const;
export type StateKey = (typeof stateOrder)[number];

/**
 * The custom-property name for a token path.
 *
 *   cssVar('color', 'surface', 'ink')  ->  'var(--ais-color-surface-ink)'
 *
 * Use this instead of writing the string by hand, so a rename in tokens.json
 * fails the typecheck rather than silently rendering the wrong colour.
 */
export function cssVar(...path: string[]): string {
  const name = path
    .map((p) => p.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase())
    .join('-');
  return `var(--ais-${name})`;
}
