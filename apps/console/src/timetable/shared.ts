import type { Strings } from '../i18n/strings.js';
import { TimetableError } from './timetable.source.js';

export const ease = [0.22, 1, 0.36, 1] as const;

export const selectClass =
  'h-10 w-full rounded-inner border border-border-strong bg-card px-3 text-body text-foreground disabled:opacity-60';

/** What to say about a refused or failed call. The API's own sentence wins; it names the clash. */
export function failureText(t: Strings, error: unknown, fallback: string): string {
  if (error instanceof TimetableError) {
    if (error.status === 0) return t.timetable.offlineWrite;
    if (error.said) return error.said;
  }
  return fallback;
}
