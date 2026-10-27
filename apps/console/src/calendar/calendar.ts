import type { CalendarEntry, CalendarKind } from './calendar.source.js';

export const KINDS: readonly CalendarKind[] = ['holiday', 'non_working', 'exam', 'event'];

/** Why a form cannot be sent, as data - the screen words it in the reader's language. */
export type FormProblem = 'title' | 'start' | 'end' | 'order' | 'span';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether this is a day that exists (2026-02-30 is not). */
export function realDay(value: string): boolean {
  const m = DAY.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(y, mo - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === mo - 1 && at.getUTCDate() === d;
}

const MS_DAY = 86_400_000;
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_DAY);
}

/**
 * The first reason an entry cannot be saved, or null. The API's rules, so a
 * person is told before a request: a title, real days, an end not before the
 * start, and less than a year. The API still refuses anything that gets past.
 */
export function formProblem(f: { title: string; startsOn: string; endsOn: string }): FormProblem | null {
  if (!f.title.trim()) return 'title';
  if (!realDay(f.startsOn)) return 'start';
  const end = f.endsOn || f.startsOn;
  if (!realDay(end)) return 'end';
  if (end < f.startsOn) return 'order';
  if (daysBetween(f.startsOn, end) >= 365) return 'span';
  return null;
}

/** Entries grouped by the month they start in, in order. */
export function byMonth(entries: readonly CalendarEntry[]): { month: string; entries: CalendarEntry[] }[] {
  const sorted = [...entries].sort(
    (a, b) => a.startsOn.localeCompare(b.startsOn) || a.endsOn.localeCompare(b.endsOn) || a.title.localeCompare(b.title),
  );
  const groups: { month: string; entries: CalendarEntry[] }[] = [];
  for (const entry of sorted) {
    const month = entry.startsOn.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last && last.month === month) last.entries.push(entry);
    else groups.push({ month, entries: [entry] });
  }
  return groups;
}

/** "November 2026" in the reader's language. */
export function monthLabel(month: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
}

/** "8 Nov" in the reader's language. */
export function dayLabel(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}
