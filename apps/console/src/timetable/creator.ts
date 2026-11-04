/**
 * The timetable creator's arithmetic (S4-WEB-51), kept apart from the screen
 * so each rule can be read and tested on its own.
 *
 * - The day is drawn from a few numbers - a start, so many periods of so many
 *   minutes, breaks after this one and that one - the way a school describes
 *   it, and every bell time follows from them.
 * - Capacity is the honest check before solving: a class cannot take more
 *   periods than its week has, and a subject cannot be taught more than its
 *   teachers' caps allow.
 * - Until the solver chooses teachers itself (S4-API-51), the creator picks
 *   one per section and subject: the hardest lessons to staff first, each to
 *   the qualified teacher with the most room under their cap, preferring one
 *   already teaching that section. A lesson nobody can take is sent without a
 *   teacher and comes back as a gap, said rather than hidden.
 */

export type PeriodKind = 'teaching' | 'break' | 'assembly' | 'activity';

export interface BreakSpec {
  /** After this teaching period (1-based). */
  after: number;
  minutes: number;
  name: string;
}

export interface DaySpec {
  /** "08:30". */
  start: string;
  periods: number;
  periodMinutes: number;
  breaks: BreakSpec[];
}

export interface DayRow {
  name: string;
  startsAt: string;
  endsAt: string;
  kind: PeriodKind;
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const toClock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Every bell of the day, in order. Breaks after the last period are ignored. */
export function buildDay(spec: DaySpec, periodName: (n: number) => string): DayRow[] {
  const rows: DayRow[] = [];
  let at = toMinutes(spec.start);
  const breaks = [...spec.breaks].filter((b) => b.after >= 1 && b.after < spec.periods).sort((a, b) => a.after - b.after);
  for (let n = 1; n <= spec.periods; n += 1) {
    rows.push({ name: periodName(n), startsAt: toClock(at), endsAt: toClock(at + spec.periodMinutes), kind: 'teaching' });
    at += spec.periodMinutes;
    for (const b of breaks.filter((x) => x.after === n)) {
      rows.push({ name: b.name.trim() || 'Break', startsAt: toClock(at), endsAt: toClock(at + b.minutes), kind: 'break' });
      at += b.minutes;
    }
  }
  return rows;
}

/** A bell schedule is one calendar day, so a day that reaches midnight has no times to save. */
export function endsPastMidnight(spec: DaySpec): boolean {
  const breaks = spec.breaks.filter((b) => b.after >= 1 && b.after < spec.periods).reduce((n, b) => n + b.minutes, 0);
  return toMinutes(spec.start) + spec.periods * spec.periodMinutes + breaks >= 24 * 60;
}

/** The school's current day read back as numbers, so the form opens on what is there. */
export function specOf(rows: readonly DayRow[], fallback: DaySpec): DaySpec {
  const ordered = [...rows].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const teaching = ordered.filter((r) => r.kind === 'teaching');
  const first = ordered[0];
  if (!first || teaching.length === 0) return fallback;
  const lengths = teaching.map((r) => toMinutes(r.endsAt) - toMinutes(r.startsAt));
  const common = mode(lengths);
  const breaks: BreakSpec[] = [];
  let seen = 0;
  for (const r of ordered) {
    if (r.kind === 'teaching') seen += 1;
    else if (seen > 0) breaks.push({ after: seen, minutes: toMinutes(r.endsAt) - toMinutes(r.startsAt), name: r.name });
  }
  return { start: first.startsAt, periods: teaching.length, periodMinutes: common, breaks };
}

function mode(xs: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 40;
}

export const dayEnds = (rows: readonly DayRow[]) => rows.at(-1)?.endsAt ?? '';

/** Twelve subject colours, light card and strong ink, distinct side by side. */
export const SUBJECT_COLOURS = [
  { bg: '#E0EDFF', ink: '#1D4ED8', bar: '#3B82F6' },
  { bg: '#DCFCE7', ink: '#15803D', bar: '#22C55E' },
  { bg: '#FEF3C7', ink: '#B45309', bar: '#F59E0B' },
  { bg: '#FCE7F3', ink: '#BE185D', bar: '#EC4899' },
  { bg: '#EDE9FE', ink: '#6D28D9', bar: '#8B5CF6' },
  { bg: '#CCFBF1', ink: '#0F766E', bar: '#14B8A6' },
  { bg: '#FFE4E6', ink: '#BE123C', bar: '#F43F5E' },
  { bg: '#E0F2FE', ink: '#0369A1', bar: '#0EA5E9' },
  { bg: '#ECFCCB', ink: '#4D7C0F', bar: '#84CC16' },
  { bg: '#FFEDD5', ink: '#C2410C', bar: '#F97316' },
  { bg: '#F3E8FF', ink: '#7E22CE', bar: '#A855F7' },
  { bg: '#E2E8F0', ink: '#334155', bar: '#64748B' },
] as const;

export const colourOf = (subjectIds: readonly string[], id: string | null) =>
  SUBJECT_COLOURS[Math.max(0, subjectIds.indexOf(id ?? '')) % SUBJECT_COLOURS.length] ?? SUBJECT_COLOURS[0];

// ------------------------------------------------------------- the plan

export interface PlanSection {
  id: string;
  classId: string;
  label: string;
}

export interface PlanTeacher {
  staffId: string;
  name: string;
  subjectIds: readonly string[];
  maxPerWeek: number | null;
}

export interface PlanCell {
  classId: string;
  subjectId: string;
  periodsPerWeek: number | null;
}

export interface PlannedLesson {
  sectionId: string;
  subjectId: string;
  periodsPerWeek: number;
  teacherStaffId: string | null;
}

export interface Plan {
  lessons: PlannedLesson[];
  /** Periods a week each teacher is given. */
  load: Map<string, number>;
  /** Lessons nobody qualified had room for. */
  unstaffed: PlannedLesson[];
}

/** Periods a week each class takes in total. */
export function classTotals(cells: readonly PlanCell[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const c of cells) totals.set(c.classId, (totals.get(c.classId) ?? 0) + (c.periodsPerWeek ?? 0));
  return totals;
}

/**
 * Teachers chosen for every section's subjects. `weekSlots` stands in for the
 * cap of a teacher who has none: nobody can teach more periods than the week has.
 */
export function plan(
  sections: readonly PlanSection[],
  cells: readonly PlanCell[],
  teachers: readonly PlanTeacher[],
  weekSlots: number,
): Plan {
  const want: PlannedLesson[] = [];
  for (const section of sections) {
    for (const c of cells) {
      if (c.classId === section.classId && c.periodsPerWeek) {
        want.push({ sectionId: section.id, subjectId: c.subjectId, periodsPerWeek: c.periodsPerWeek, teacherStaffId: null });
      }
    }
  }
  const able = (subjectId: string) => teachers.filter((t) => t.subjectIds.includes(subjectId));
  const cap = (t: PlanTeacher) => Math.min(t.maxPerWeek ?? weekSlots, weekSlots);
  const load = new Map<string, number>(teachers.map((t) => [t.staffId, 0]));
  const teaches = new Map<string, Set<string>>();

  // The hardest to staff first: fewest teachers able, then the biggest lesson.
  const order = [...want].sort(
    (a, b) =>
      able(a.subjectId).length - able(b.subjectId).length ||
      b.periodsPerWeek - a.periodsPerWeek ||
      a.sectionId.localeCompare(b.sectionId) ||
      a.subjectId.localeCompare(b.subjectId),
  );
  const unstaffed: PlannedLesson[] = [];
  for (const lesson of order) {
    const room = (t: PlanTeacher) => cap(t) - (load.get(t.staffId) ?? 0);
    const choice = able(lesson.subjectId)
      .filter((t) => room(t) >= lesson.periodsPerWeek)
      .sort(
        (a, b) =>
          Number(teaches.get(b.staffId)?.has(lesson.sectionId) ?? false) -
            Number(teaches.get(a.staffId)?.has(lesson.sectionId) ?? false) ||
          room(b) - room(a) ||
          a.name.localeCompare(b.name),
      )[0];
    if (!choice) {
      unstaffed.push(lesson);
      continue;
    }
    lesson.teacherStaffId = choice.staffId;
    load.set(choice.staffId, (load.get(choice.staffId) ?? 0) + lesson.periodsPerWeek);
    if (!teaches.has(choice.staffId)) teaches.set(choice.staffId, new Set());
    teaches.get(choice.staffId)?.add(lesson.sectionId);
  }
  return { lessons: want, load, unstaffed };
}

/** Periods a week a subject needs across every section, against what its teachers can give. */
export function subjectBalance(
  sections: readonly PlanSection[],
  cells: readonly PlanCell[],
  teachers: readonly PlanTeacher[],
  subjectId: string,
  weekSlots: number,
): { need: number; supply: number } {
  const need = sections.reduce(
    (n, s) => n + (cells.find((c) => c.classId === s.classId && c.subjectId === subjectId)?.periodsPerWeek ?? 0),
    0,
  );
  const supply = teachers
    .filter((t) => t.subjectIds.includes(subjectId))
    .reduce((n, t) => n + Math.min(t.maxPerWeek ?? weekSlots, weekSlots), 0);
  return { need, supply };
}
