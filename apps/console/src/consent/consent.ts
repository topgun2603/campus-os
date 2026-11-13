import type { ConsentRegisterRow } from './consent.source.js';

/** The local calendar day, YYYY-MM-DD. */
export function todayOf(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/**
 * The instant a guardian's consent is dated, from the day the office typed.
 *
 * A date has no time, and the API refuses the future. Noon is the natural
 * stand-in for a past day, but noon today is still ahead of a morning clock and
 * would be refused for a consent given an hour ago. So today is "now", and any
 * other day is local noon. A future day stays in the future and the API says
 * so; the screen does not second-guess it. Null if the text is not a date.
 */
export function decidedAtOf(date: string, now: Date = new Date()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const noon = new Date(`${date}T12:00:00`);
  if (Number.isNaN(noon.getTime())) return null;
  return (todayOf(now) === date ? now : noon).toISOString();
}

/** "Grade 8 A" for a pupil, or a dash when they are in no section. */
export function classOf(row: Pick<ConsentRegisterRow, 'className' | 'sectionName'>): string {
  return [row.className, row.sectionName].filter(Boolean).join(' ') || '-';
}

/** The most pupils one bulk grant takes (the API's limit). */
export const BULK_LIMIT = 200;

/** Whether a pupil can be ticked for a bulk grant: consent not already in force. */
export function tickable(row: Pick<ConsentRegisterRow, 'state'>): boolean {
  return row.state !== 'granted';
}

/** One key per form; a retry of the same form reuses it so the API records nothing twice. */
export function newKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return `consent-${c?.randomUUID ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;
}
