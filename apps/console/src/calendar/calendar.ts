import { intlTag } from '../i18n/strings.js';

/**
 * Dates as the school calendar words them. The calendar's own screen was
 * folded into the events page (S4-WEB-90); these two remain, shared by it.
 */

/** "November 2026" in the reader's language. */
export function monthLabel(month: string, locale: string): string {
  return new Intl.DateTimeFormat(intlTag(locale), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
}

/** "8 Nov" in the reader's language. */
export function dayLabel(day: string, locale: string): string {
  return new Intl.DateTimeFormat(intlTag(locale), {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}
