import type { BedView, BlockKind, BookingView, HostelPupil, TicketView } from './facilities.source.js';

/** What the grid draws for a bed, as data - the screen words and colours it. */
export type BedState = BedView['state'];

/** The first letters of a name, for the small cell a bed is drawn in. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/**
 * Whether a pupil's recorded gender fits a block, as the API will judge it.
 * Gender is free text in the register, so it is matched loosely, and a pupil
 * with none recorded fits only a mixed block. The API remains the boundary;
 * this only stops the screen offering a pupil it already knows will be refused.
 */
export function fitsBlock(kind: BlockKind, gender: HostelPupil['gender']): boolean {
  if (kind === 'mixed') return true;
  const g = gender?.trim().toLowerCase() ?? '';
  if (!g) return false;
  return (kind === 'boys' ? ['male', 'm', 'boy', 'boys'] : ['female', 'f', 'girl', 'girls']).includes(g);
}

/** Labels B1..Bn for a room with n beds. */
export function bedLabels(count: number): string[] {
  return Array.from({ length: Math.max(0, Math.min(40, Math.trunc(count))) }, (_, i) => `B${i + 1}`);
}

/** Whether a job still has to be done. */
export function isActive(ticket: Pick<TicketView, 'status'>): boolean {
  return ticket.status !== 'closed';
}

/** A local date (YYYY-MM-DD) and time (HH:MM) as the instant they name on this machine, as ISO. Null if either is malformed. */
export function instantOf(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const at = new Date(`${date}T${time}:00`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** A booking's span for display, in the viewer's locale. */
export function span(booking: Pick<BookingView, 'startsAt' | 'endsAt'>, locale: string): string {
  const start = new Date(booking.startsAt);
  const end = new Date(booking.endsAt);
  const day = start.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const hm = (d: Date) => d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${day}, ${hm(start)}–${hm(end)}`;
}
