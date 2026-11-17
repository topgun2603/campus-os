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

/** One page of the printed timetable: a class's week or a teacher's (S4-WEB-126). */
export interface PrintPage {
  kind: 'class' | 'teacher';
  id: string;
  label: string;
  entries: TimetableEntry[];
}

/**
 * The pages to print: every class (or teacher) in label order, or only the one
 * asked for. A teacher's page holds the classes they teach; a class's page all
 * of its own, a gap included, as the gap is what the page is for.
 */
export function printPages(kind: 'class' | 'teacher', only: string, entries: readonly TimetableEntry[]): PrintPage[] {
  const who = kind === 'class' ? sectionsOf(entries).map((s) => ({ id: s.id, label: s.label })) : teachersOf(entries).map((x) => ({ id: x.id, label: x.name }));
  return who
    .filter((w) => !only || w.id === only)
    .map((w) => ({
      kind,
      id: w.id,
      label: w.label,
      entries: entries.filter((e) => (kind === 'class' ? e.sectionId === w.id : e.teacherStaffId === w.id)),
    }));
}

/** A day and period: where a class sits in the week. */
export interface Slot {
  day: number;
  periodId: string;
}

/**
 * One class the proposal puts somewhere else. `from` is null for a class the
 * grid does not have (the proposal adds it); `to` is null for one the proposal
 * leaves out.
 */
export interface ClassMove {
  sectionId: string;
  subjectId: string | null;
  teacherStaffId: string | null;
  from: Slot | null;
  to: Slot | null;
}

/** A teacher whose number of classes on one day the proposal changes. */
export interface TeacherDayChange {
  teacherStaffId: string;
  day: number;
  before: number;
  after: number;
}

export interface ProposalDiff {
  moves: ClassMove[];
  teacherDays: TeacherDayChange[];
}

/**
 * What committing a proposal would do, class by class (S4-WEB-125).
 *
 * Re-solving keeps who teaches what and moves only when, so a class is matched
 * by section, subject and teacher. Within one such group, the slots the grid
 * has and the proposal does not are paired, in week order, with the slots the
 * proposal has and the grid does not: each pair is one move. Anything left
 * unpaired is a class added or left out. Only the proposal's sections and days
 * are compared, as Commit replaces only those.
 */
export function proposalDiff(
  proposal: TimetableProposal,
  current: readonly TimetableEntry[],
  periodOrder: ReadonlyMap<string, number>,
): ProposalDiff {
  const sections = new Set(proposal.sectionIds);
  const days = new Set(proposal.days);
  const before = current.filter((e) => sections.has(e.sectionId) && days.has(e.dayOfWeek));
  const group = (e: { sectionId: string; subjectId?: string | null; teacherStaffId?: string | null }) =>
    `${e.sectionId}|${e.subjectId ?? ''}|${e.teacherStaffId ?? ''}`;
  const slotKey = (s: Slot) => `${s.day}:${s.periodId}`;
  const order = (a: Slot, b: Slot) =>
    a.day - b.day || (periodOrder.get(a.periodId) ?? 0) - (periodOrder.get(b.periodId) ?? 0);

  type Group = { sectionId: string; subjectId: string | null; teacherStaffId: string | null; was: Slot[]; will: Slot[] };
  const groups = new Map<string, Group>();
  const into = (
    e: { sectionId: string; subjectId?: string | null; teacherStaffId?: string | null },
    slot: Slot,
    side: 'was' | 'will',
  ) => {
    const k = group(e);
    let g = groups.get(k);
    if (!g) {
      g = { sectionId: e.sectionId, subjectId: e.subjectId ?? null, teacherStaffId: e.teacherStaffId ?? null, was: [], will: [] };
      groups.set(k, g);
    }
    g[side].push(slot);
  };
  for (const e of before) into(e, { day: e.dayOfWeek, periodId: e.periodId }, 'was');
  for (const e of proposal.entries) into(e, { day: e.dayOfWeek, periodId: e.periodId }, 'will');

  const moves: ClassMove[] = [];
  for (const g of groups.values()) {
    // Multiset difference: a slot held twice and kept once is one left out.
    const left = new Map<string, number>();
    for (const s of g.will) left.set(slotKey(s), (left.get(slotKey(s)) ?? 0) + 1);
    const gone: Slot[] = [];
    for (const s of g.was) {
      const n = left.get(slotKey(s)) ?? 0;
      if (n > 0) left.set(slotKey(s), n - 1);
      else gone.push(s);
    }
    const kept = new Map<string, number>();
    for (const s of g.was) kept.set(slotKey(s), (kept.get(slotKey(s)) ?? 0) + 1);
    const came: Slot[] = [];
    for (const s of g.will) {
      const n = kept.get(slotKey(s)) ?? 0;
      if (n > 0) kept.set(slotKey(s), n - 1);
      else came.push(s);
    }
    gone.sort(order);
    came.sort(order);
    for (let i = 0; i < Math.max(gone.length, came.length); i++) {
      moves.push({
        sectionId: g.sectionId,
        subjectId: g.subjectId,
        teacherStaffId: g.teacherStaffId,
        from: gone[i] ?? null,
        to: came[i] ?? null,
      });
    }
  }
  moves.sort((a, b) => order((a.from ?? a.to)!, (b.from ?? b.to)!));

  const count = (list: readonly { teacherStaffId?: string | null; dayOfWeek: number }[]) => {
    const n = new Map<string, number>();
    for (const e of list) if (e.teacherStaffId) n.set(`${e.teacherStaffId}|${e.dayOfWeek}`, (n.get(`${e.teacherStaffId}|${e.dayOfWeek}`) ?? 0) + 1);
    return n;
  };
  const was = count(before);
  const will = count(proposal.entries);
  const teacherDays: TeacherDayChange[] = [];
  for (const k of new Set([...was.keys(), ...will.keys()])) {
    const b = was.get(k) ?? 0;
    const a = will.get(k) ?? 0;
    if (a === b) continue;
    const [teacherStaffId, day] = k.split('|');
    teacherDays.push({ teacherStaffId: teacherStaffId!, day: Number(day), before: b, after: a });
  }
  teacherDays.sort((x, y) => x.teacherStaffId.localeCompare(y.teacherStaffId) || x.day - y.day);
  return { moves, teacherDays };
}
