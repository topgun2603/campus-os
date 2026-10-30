import { TINTS } from '../ui/tint.js';
import type { Tint } from '../ui/tint.js';
import type { Period, TimetableEntry, TimetableProposal } from './timetable.source.js';

/** Sunday off, as the calendar assumes for a campus nobody has set. */
export const DEFAULT_OFF_DAYS: readonly number[] = [7];

/**
 * The weekdays to draw, Monday 1 to Sunday 7: those the campus opens, plus any
 * day that holds a lesson regardless (a Saturday the school forgot to open on
 * the calendar still has lessons in it, and hiding them would hide a clash).
 */
export function shownDays(offDays: readonly number[] | null, entries: readonly TimetableEntry[]): number[] {
  const off = new Set(offDays ?? DEFAULT_OFF_DAYS);
  const used = new Set(entries.map((e) => e.dayOfWeek));
  return [1, 2, 3, 4, 5, 6, 7].filter((d) => !off.has(d) || used.has(d));
}

/** Lessons nobody is assigned to teach. */
export function gapsOf(entries: readonly TimetableEntry[]): TimetableEntry[] {
  return entries.filter((e) => e.teacherStaffId === null);
}

const byLabel = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

/** Entries keyed `day:periodId`, in section-label order. */
export function byCell(entries: readonly TimetableEntry[]): Map<string, TimetableEntry[]> {
  const cells = new Map<string, TimetableEntry[]>();
  for (const e of entries) {
    const key = `${e.dayOfWeek}:${e.periodId}`;
    cells.set(key, [...(cells.get(key) ?? []), e]);
  }
  for (const list of cells.values()) list.sort((a, b) => byLabel(a.sectionLabel, b.sectionLabel));
  return cells;
}

/** The sections in the grid, in label order. */
export function sectionsOf(entries: readonly TimetableEntry[]): { id: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const e of entries) seen.set(e.sectionId, e.sectionLabel);
  return [...seen].map(([id, label]) => ({ id, label })).sort((a, b) => byLabel(a.label, b.label));
}

/** The teachers in the grid, by name. */
export function teachersOf(entries: readonly TimetableEntry[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const e of entries) if (e.teacherStaffId && e.teacherName) seen.set(e.teacherStaffId, e.teacherName);
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Only a teaching period can hold a lesson; the others are drawn as a band. */
export const isTeaching = (p: Period): boolean => p.kind === 'teaching';

/** Today as the calendar writes it, in the browser's own day. */
export function todayIso(now: Date = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${m}-${d}`;
}

/** ISO weekday (Monday 1 to Sunday 7) of a calendar day, or null if it is not a real one. */
export function weekdayOf(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(y, mo - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d) return null;
  return at.getUTCDay() === 0 ? 7 : at.getUTCDay();
}

/** A weekday's name in the reader's language. 2026-10-26 was a Monday, so day n is the 25th plus n. */
export function dayName(day: number, locale: string, width: 'long' | 'short' = 'short'): string {
  return new Date(Date.UTC(2026, 9, 25 + day)).toLocaleDateString(locale, { weekday: width, timeZone: 'UTC' });
}

export interface ProposalChange {
  /** Lessons in the proposed week that sit somewhere the grid does not have them. */
  moved: number;
  /** Lessons in the proposed week with no teacher: the gaps it would leave. */
  gaps: number;
  /** Lessons the proposal holds in all. */
  lessons: number;
}

/**
 * How a proposed week differs from the grid, so a person sees what they are
 * about to commit. A lesson is "the same" when the section, day, period,
 * subject and teacher all match one in the grid.
 */
export function proposalChange(proposal: TimetableProposal, current: readonly TimetableEntry[]): ProposalChange {
  const sections = new Set(proposal.sectionIds);
  const key = (e: {
    sectionId: string;
    dayOfWeek: number;
    periodId: string;
    subjectId?: string | null;
    teacherStaffId?: string | null;
  }) => `${e.sectionId}|${e.dayOfWeek}|${e.periodId}|${e.subjectId ?? ''}|${e.teacherStaffId ?? ''}`;
  const held = new Set(current.filter((e) => sections.has(e.sectionId) && proposal.days.includes(e.dayOfWeek)).map(key));
  return {
    moved: proposal.entries.filter((e) => !held.has(key(e))).length,
    gaps: proposal.entries.filter((e) => e.teacherStaffId === null).length,
    lessons: proposal.entries.length,
  };
}

/** Whose week the grid shows: one section's, or one teacher's. */
export type WeekOf = 'section' | 'teacher';

export interface Subject {
  id: string;
  name: string;
  tint: Tint;
}

/**
 * The subjects in the grid, each with its colour. Colours are dealt in name
 * order across the whole campus, so Science is the same colour in every
 * section's and every teacher's week; a seventh subject shares a colour with
 * the first, and its name on the cell still tells them apart.
 */
export function subjectsOf(entries: readonly TimetableEntry[]): Subject[] {
  const seen = new Map<string, string>();
  for (const e of entries) if (e.subjectId) seen.set(e.subjectId, e.subjectName ?? '');
  return [...seen]
    .sort((a, b) => a[1].localeCompare(b[1], 'en') || a[0].localeCompare(b[0]))
    .map(([id, name], i) => ({ id, name, tint: TINTS[i % TINTS.length] as Tint }));
}

/** One section's or one teacher's lessons. An empty pick is nobody's: no lessons. */
export function weekOf(entries: readonly TimetableEntry[], of: WeekOf, id: string): TimetableEntry[] {
  if (!id) return [];
  return entries.filter((e) => (of === 'section' ? e.sectionId === id : e.teacherStaffId === id));
}
