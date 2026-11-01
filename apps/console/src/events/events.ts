import type {
  AudienceClass,
  CalendarEntry,
  EventDraft,
  EventPatch,
  EventStatus,
  SchoolEvent,
} from './events.source.js';
import type { DayChip } from './MonthCalendar.js';

/** Why a form cannot be sent, as data - the screen words it in the reader's language. */
export type EventProblem = 'title' | 'campus' | 'start' | 'end' | 'order' | 'span' | 'times' | 'timeOrder' | 'audience';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MS_DAY = 86_400_000;

/** Whether this is a day that exists (2026-02-30 is not). */
export function realDay(value: string): boolean {
  const m = DAY.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(y, mo - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === mo - 1 && at.getUTCDate() === d;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_DAY);
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * MS_DAY).toISOString().slice(0, 10);
}

/** Today's date in the browser's own clock, as YYYY-MM-DD. */
export function todayLocal(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** The month a day is in, as YYYY-MM. */
export const monthOf = (day: string): string => day.slice(0, 7);

/** The month before or after another, as YYYY-MM. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const at = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The first and last day of a month. */
export function monthWindow(month: string): { from: string; to: string } {
  const from = `${month}-01`;
  return { from, to: addDays(`${shiftMonth(month, 1)}-01`, -1) };
}

export interface GridDay {
  day: string;
  inMonth: boolean;
}

/**
 * The month as weeks, Monday first, padded with the neighbouring months' days
 * so every week has seven. The padding days carry `inMonth: false`; the grid
 * draws them quiet and the data window does not cover them.
 */
export function monthGrid(month: string): GridDay[][] {
  const { from, to } = monthWindow(month);
  const lead = (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(from, -lead);
  const length = Math.ceil((lead + daysBetween(from, to) + 1) / 7) * 7;
  const weeks: GridDay[][] = [];
  for (let i = 0; i < length; i += 7) {
    weeks.push(
      Array.from({ length: 7 }, (_, d) => {
        const day = addDays(start, i + d);
        return { day, inMonth: day >= from && day <= to };
      }),
    );
  }
  return weeks;
}

/** Whether an item covering `startsOn` to `endsOn` is on this day. */
export const covers = (item: { startsOn: string; endsOn: string }, day: string): boolean =>
  item.startsOn <= day && item.endsOn >= day;

export const eventsOn = (events: readonly SchoolEvent[], day: string): SchoolEvent[] =>
  events.filter((e) => covers(e, day));

export const holidaysOn = (holidays: readonly CalendarEntry[], day: string): CalendarEntry[] =>
  holidays.filter((h) => covers(h, day));

/** Earliest first; an all-day event before a timed one on the same day. */
export function sortEvents(events: readonly SchoolEvent[]): SchoolEvent[] {
  return [...events].sort(
    (a, b) =>
      a.startsOn.localeCompare(b.startsOn) ||
      (a.startsAt ?? '').localeCompare(b.startsAt ?? '') ||
      a.title.localeCompare(b.title),
  );
}

export interface EventForm {
  title: string;
  branchId: string;
  description: string;
  location: string;
  startsOn: string;
  endsOn: string;
  startsAt: string;
  endsAt: string;
  /** campus: everyone at the campus; class: one class; section: one section. */
  audience: 'campus' | 'class' | 'section';
  classId: string;
  sectionId: string;
}

export const emptyForm = (day: string, branchId: string): EventForm => ({
  title: '',
  branchId,
  description: '',
  location: '',
  startsOn: day,
  endsOn: '',
  startsAt: '',
  endsAt: '',
  audience: 'campus',
  classId: '',
  sectionId: '',
});

export function formFromEvent(e: SchoolEvent): EventForm {
  return {
    title: e.title,
    branchId: e.branchId,
    description: e.description ?? '',
    location: e.location ?? '',
    startsOn: e.startsOn,
    endsOn: e.endsOn === e.startsOn ? '' : e.endsOn,
    startsAt: e.startsAt ?? '',
    endsAt: e.endsAt ?? '',
    audience: e.audience.kind,
    classId: e.audience.classId ?? '',
    sectionId: e.audience.sectionId ?? '',
  };
}

/**
 * The first reason an event cannot be saved, or null. The API's rules, so a
 * person is told before a request: a title, a campus, real days, an end not
 * before the start, less than a year, both times or neither with the end after
 * the start on a single day, and a class or section when the audience names one.
 * The API still refuses anything that gets past.
 */
export function formProblem(f: EventForm): EventProblem | null {
  if (!f.title.trim()) return 'title';
  if (!f.branchId) return 'campus';
  if (!realDay(f.startsOn)) return 'start';
  const end = f.endsOn || f.startsOn;
  if (!realDay(end)) return 'end';
  if (end < f.startsOn) return 'order';
  if (daysBetween(f.startsOn, end) >= 365) return 'span';
  const timed = f.startsAt !== '' || f.endsAt !== '';
  if (timed) {
    if (!TIME.test(f.startsAt) || !TIME.test(f.endsAt)) return 'times';
    if (end === f.startsOn && f.endsAt <= f.startsAt) return 'timeOrder';
  }
  if (f.audience === 'class' && !f.classId) return 'audience';
  if (f.audience === 'section' && !f.sectionId) return 'audience';
  return null;
}

/** The request body for a draft. */
export function draftOf(f: EventForm): EventDraft {
  return {
    branchId: f.branchId,
    title: f.title.trim(),
    ...(f.description.trim() ? { description: f.description.trim() } : {}),
    ...(f.location.trim() ? { location: f.location.trim() } : {}),
    startsOn: f.startsOn,
    ...(f.endsOn && f.endsOn !== f.startsOn ? { endsOn: f.endsOn } : {}),
    ...(f.startsAt ? { startsAt: f.startsAt, endsAt: f.endsAt } : {}),
    ...(f.audience === 'class' ? { audience: { classId: f.classId } } : {}),
    ...(f.audience === 'section' ? { audience: { sectionId: f.sectionId } } : {}),
  };
}

/** The request body for a change: everything the form holds, since the API saves nothing that is unchanged. */
export function patchOf(f: EventForm): EventPatch {
  return {
    title: f.title.trim(),
    description: f.description.trim() || null,
    location: f.location.trim() || null,
    startsOn: f.startsOn,
    endsOn: f.endsOn || f.startsOn,
    startsAt: f.startsAt || null,
    endsAt: f.startsAt ? f.endsAt : null,
    audience:
      f.audience === 'class' ? { classId: f.classId } : f.audience === 'section' ? { sectionId: f.sectionId } : {},
  };
}

/** The classes of a campus, for the audience picker. */
export const classesAt = (classes: readonly AudienceClass[], branchId: string): AudienceClass[] =>
  classes.filter((c) => c.branchId === branchId);

/** Which badge tone a status wears. */
export const STATUS_TONE: Record<EventStatus, 'pending' | 'paid' | 'skipped'> = {
  draft: 'pending',
  published: 'paid',
  cancelled: 'skipped',
};

/** Counts for the strip above the grid. */
export function tally(events: readonly SchoolEvent[]): Record<EventStatus, number> {
  const out: Record<EventStatus, number> = { draft: 0, published: 0, cancelled: 0 };
  for (const e of events) out[e.status] += 1;
  return out;
}

/** "9:00 to 13:30", or null for an all-day event. */
export function timeSpan(e: Pick<SchoolEvent, 'startsAt' | 'endsAt'>): string | null {
  return e.startsAt && e.endsAt ? `${e.startsAt}–${e.endsAt}` : null;
}

/**
 * What a day carries as chips, in the colours the calendars share: a holiday
 * green, a closure rose, an exam day purple, a published event blue, a draft
 * amber and a cancelled one rose, struck through.
 */
export function chipsFor(
  events: readonly SchoolEvent[],
  holidays: readonly CalendarEntry[],
  day: string,
): DayChip[] {
  const off = holidaysOn(holidays, day).map<DayChip>((h) => ({
    key: `h-${h.id}`,
    label: h.title,
    kind: 'holiday',
    tint: h.kind === 'exam' ? 'purple' : h.kind === 'non_working' ? 'rose' : h.kind === 'event' ? 'blue' : 'green',
  }));
  const on = eventsOn(events, day).map<DayChip>((e) => ({
    key: `e-${e.id}`,
    label: e.title,
    kind: 'event',
    tint: e.status === 'published' ? 'blue' : e.status === 'draft' ? 'amber' : 'rose',
    ...(e.status === 'draft' ? { draft: true } : {}),
    ...(e.status === 'cancelled' ? { struck: true } : {}),
  }));
  return [...off, ...on];
}
