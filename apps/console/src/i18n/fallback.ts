/**
 * A language that may be missing words, and the English that fills them.
 *
 * Hindi is a `Strings`: a key it lacks is a compile error, which is the rule the
 * string layer was built on (strings.ts). Tamil arrived later (owner,
 * 2026-11-16) with the instruction that a missing word falls back to English
 * rather than breaking, so a Tamil table is a deep partial of the English one
 * and is read through `withFallback`. Today it has every key Hindi has; the
 * fallback is for the screen that is added next week with English and Hindi
 * only.
 *
 * Only plain objects are merged key by key. A string, a function (a sentence
 * with a number in it) or an array (an ordered list of steps) is a whole
 * translation: it is taken from the Tamil when present and from English when
 * not, never half and half.
 */
export type TamilOf<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly unknown[]
    ? T
    : T extends object
      ? { [K in keyof T]?: TamilOf<T[K]> }
      : T;

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function withFallback<T>(base: T, partial: NoInfer<TamilOf<T>> | undefined): T {
  if (partial === undefined) return base;
  if (!isPlain(base) || !isPlain(partial)) return partial as T;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(partial)) {
    if (value === undefined) continue;
    out[key] = withFallback((base as Record<string, unknown>)[key], value as never);
  }
  return out as T;
}
