import type { CareersStrings } from '../i18n/careers.strings.js';
import { CareersError, schoolNotes, type Posting } from './careers.source.js';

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

/** 'YYYY-MM' as a month and year in the person's language: "Jun 2024". */
export function monthText(month: string, locale: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1)),
  );
}

/** "Jun 2020 – Present" for the current job, "Jun 2020 – Mar 2023" otherwise. */
export function monthRange(e: { from: string; to: string | null; current: boolean }, locale: string, present: string): string {
  const end = e.current || e.to === null ? present : monthText(e.to, locale);
  return `${monthText(e.from, locale)} – ${end}`;
}

const monthIndex = (month: string): number => {
  const [y, m] = month.split('-').map(Number);
  return (y ?? 0) * 12 + ((m ?? 1) - 1);
};

/**
 * How long a job ran, counting both months: June 2020 to June 2020 is one month.
 * The current job runs to `now`'s month, in India.
 */
export function tenure(e: { from: string; to: string | null; current: boolean }, now = Date.now()): { years: number; months: number } {
  const end = e.current || e.to === null ? todayMonth(now) : e.to;
  const total = Math.max(1, monthIndex(end) - monthIndex(e.from) + 1);
  return { years: Math.floor(total / 12), months: total % 12 };
}

const todayMonth = (now: number): string => new Date(now + 330 * 60_000).toISOString().slice(0, 7);

/** Newest first: the current job on top, then by when each started. Does not change the list given. */
export const newestFirst = <T extends { from: string; current: boolean }>(list: readonly T[]): T[] =>
  [...list].sort((a, b) => Number(b.current) - Number(a.current) || (a.from < b.from ? 1 : a.from > b.from ? -1 : 0));

/** Whole years old today in India, from 'YYYY-MM-DD'; null when no date or it is not one. */
export function ageFrom(dateOfBirth: string | null, now = Date.now()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth ?? '');
  if (!m) return null;
  const [, y, mo, d] = m.map(Number) as [number, number, number, number];
  const today = new Date(now + 330 * 60_000);
  let age = today.getUTCFullYear() - y;
  if (today.getUTCMonth() + 1 < mo || (today.getUTCMonth() + 1 === mo && today.getUTCDate() < d)) age -= 1;
  return age >= 0 ? age : null;
}

/** "Residential · Girls’ school · Hindi medium": only what is not the default, so an ordinary posting says nothing. */
export function schoolLine(c: CareersStrings, p: Pick<Posting, 'mediums' | 'campus' | 'pupils' | 'perkKeys'>): string {
  const n = schoolNotes(p);
  const said = (map: Record<string, string>, key: string) => map[key] ?? key;
  return [
    n.campus ? said(c.school.campusKinds, n.campus) : '',
    n.pupils ? said(c.school.pupils, n.pupils) : '',
    ...n.mediums.map((m) => said(c.school.mediums, m)),
  ]
    .filter(Boolean)
    .join(' · ');
}
