import type { CareersStrings } from '../i18n/careers.strings.js';
import { CareersError } from './careers.source.js';

/** What a person sees for a date: the day in India, in their language. */
export function dayText(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

export function whenText(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

/** Whole rupees a month. */
export const rupeesText = (n: number): string => `₹${n.toLocaleString('en-IN')}`;

export const online = (): boolean => typeof navigator === 'undefined' || navigator.onLine !== false;

/**
 * What a refused write says. A 409 is the API's rule speaking (hired or
 * withdrawn do not move, a closed posting is not edited, a passed closing date
 * does not publish), so its own words are shown; they are written for this.
 */
export function explain(c: CareersStrings, error: unknown): string {
  if (error instanceof CareersError) {
    if (error.status === 0) return c.offlineWrite;
    if (error.said && (error.status === 400 || error.status === 409 || error.status === 403 || error.status === 422)) return `${c.refused} ${error.said}`;
    if (error.status === 409) return c.conflict;
  }
  return c.actionFailed;
}

/** Hands the browser the bytes as a file. Nothing to do where there is no browser. */
export function saveFile(blob: Blob, name: string): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
