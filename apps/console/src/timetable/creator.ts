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
 * - A section follows its class's periods unless it has an exception of its own
 *   (S4-WEB-108): a subject it does not take gets no lesson and no teacher, and
 *   a count of its own replaces the class's for that section alone.
 * - A teacher may be limited to the classes they take (S4-WEB-85): a Grade 11
 *   and 12 maths teacher is never given Grade 3 maths. No classes at all means
 *   any class, so a school that never narrows anyone plans as it always did.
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
  /** The classes this teacher takes; empty is any class. */
  classIds: readonly string[];
  maxPerWeek: number | null;
}

/** Whether a teacher may be given a lesson in this class. */
export const mayTake = (t: Pick<PlanTeacher, 'classIds'>, classId: string) => t.classIds.length === 0 || t.classIds.includes(classId);

export interface PlanCell {
  classId: string;
  subjectId: string;
  periodsPerWeek: number | null;
}

/** Where a section differs from its class; every section with no row follows the class. */
export interface PlanSectionCell {
  sectionId: string;
  subjectId: string;
  taken: boolean;
  periodsPerWeek: number | null;
}

/** Periods a week a section has of a subject: its own count, none if it does not take it, else its class's. */
export function sectionPeriods(
  section: PlanSection,
  subjectId: string,
  cells: readonly PlanCell[],
  sectionCells: readonly PlanSectionCell[] = [],
): number {
  const own = sectionCells.find((x) => x.sectionId === section.id && x.subjectId === subjectId);
  if (own) return own.taken ? (own.periodsPerWeek ?? 0) : 0;
  return cells.find((c) => c.classId === section.classId && c.subjectId === subjectId)?.periodsPerWeek ?? 0;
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
 * Periods a week a class asks of its timetable: its busiest section's, each
 * section counted with its own exceptions (S4-WEB-138). Class 11 with Science,
 * Commerce and Arts sections has thirteen subjects but no section takes more
 * than six of them, so adding up the class's subjects called a 41-period week
 * "95 of 42". A class with no sections still adds up its subjects. `busiest`
 * is named only when the sections disagree, so it is worth saying.
 */
export function classWeek(
  classId: string,
  cells: readonly PlanCell[],
  sections: readonly Pick<PlanSection, 'id' | 'classId'>[],
  sectionCells: readonly PlanSectionCell[] = [],
): { total: number; busiest: string | null } {
  const own = cells.filter((c) => c.classId === classId);
  const mine = sections.filter((s) => s.classId === classId);
  if (mine.length === 0) return { total: own.reduce((n, c) => n + (c.periodsPerWeek ?? 0), 0), busiest: null };
  const weeks = mine.map((s) => ({
    id: s.id,
    total: own.reduce((n, c) => n + sectionPeriods({ id: s.id, classId, label: '' }, c.subjectId, own, sectionCells), 0),
  }));
  const top = weeks.reduce((a, b) => (b.total > a.total ? b : a));
  return { total: top.total, busiest: weeks.some((w) => w.total !== top.total) ? top.id : null };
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
  sectionCells: readonly PlanSectionCell[] = [],
): Plan {
  const want: PlannedLesson[] = [];
  for (const section of sections) {
    for (const c of cells) {
      if (c.classId !== section.classId) continue;
      const periodsPerWeek = sectionPeriods(section, c.subjectId, cells, sectionCells);
      if (periodsPerWeek) want.push({ sectionId: section.id, subjectId: c.subjectId, periodsPerWeek, teacherStaffId: null });
    }
  }
  const classOf = new Map(sections.map((s) => [s.id, s.classId]));
  const able = (lesson: PlannedLesson) =>
    teachers.filter((t) => t.subjectIds.includes(lesson.subjectId) && mayTake(t, classOf.get(lesson.sectionId) ?? ''));
  const cap = (t: PlanTeacher) => Math.min(t.maxPerWeek ?? weekSlots, weekSlots);
  const load = new Map<string, number>(teachers.map((t) => [t.staffId, 0]));
  const teaches = new Map<string, Set<string>>();

  // The hardest to staff first: fewest teachers able, then the biggest lesson.
  const order = [...want].sort(
    (a, b) =>
      able(a).length - able(b).length ||
      b.periodsPerWeek - a.periodsPerWeek ||
      a.sectionId.localeCompare(b.sectionId) ||
      a.subjectId.localeCompare(b.subjectId),
  );
  const unstaffed: PlannedLesson[] = [];
  for (const lesson of order) {
    const room = (t: PlanTeacher) => cap(t) - (load.get(t.staffId) ?? 0);
    const choice = able(lesson)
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

/**
 * Periods a week a subject needs across every section, against what its
 * teachers can give. A teacher counts only if they may take at least one class
 * that needs the subject, and `uncovered` names the classes that need it
 * though no teacher of it may take them - the Grade 3 maths nobody is given.
 */
export function subjectBalance(
  sections: readonly PlanSection[],
  cells: readonly PlanCell[],
  teachers: readonly PlanTeacher[],
  subjectId: string,
  weekSlots: number,
  sectionCells: readonly PlanSectionCell[] = [],
): { need: number; supply: number; uncovered: string[] } {
  const periods = (s: PlanSection) => sectionPeriods(s, subjectId, cells, sectionCells);
  const need = sections.reduce((n, s) => n + periods(s), 0);
  const needing = [...new Set(sections.filter((s) => periods(s) > 0).map((s) => s.classId))];
  const takers = teachers.filter((t) => t.subjectIds.includes(subjectId));
  const supply = takers
    .filter((t) => needing.some((classId) => mayTake(t, classId)))
    .reduce((n, t) => n + Math.min(t.maxPerWeek ?? weekSlots, weekSlots), 0);
  const uncovered = needing.filter((classId) => !takers.some((t) => mayTake(t, classId)));
  return { need, supply, uncovered };
}

/**
 * The classes a teacher takes, said short and in school order: "LKG-UKG",
 * "Grade 1-5", "Grade 11, 12". Three or more neighbours become a range, fewer
 * are listed, and a name repeats its "Grade" only when it changes. Nothing
 * chosen is the empty string; the screen says "All classes" for that.
 */
/*
 * The subjects a teacher's designation and department name (S4-WEB-123).
 *
 * "Post Graduate Teacher (PGT) - Commerce & Accountancy" names Commerce and
 * Accountancy; a subject is named when every word of its name is in the text.
 * Spellings a school writes are folded first: Maths is Mathematics, and
 * Environmental Science is Environmental Studies. A language with no subject
 * of its own name (Tamil, at a school whose subject is "First language") is
 * the first language. A subject named inside a longer one that also matched -
 * Mathematics inside Business Mathematics, Science inside Social Science - is
 * left out, so a commerce teacher is not offered the maths of Grade 6.
 * Only a suggestion: the screen ticks it for a person to look at and save.
 */
const LANGUAGES = ['tamil', 'telugu', 'kannada', 'malayalam', 'sanskrit', 'french', 'urdu', 'marathi', 'bengali', 'gujarati'];
const words = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\bmaths?\b/g, 'mathematics')
    .replace(/\benvironmental science\b/g, 'environmental studies')
    .split(/[^a-z]+/)
    .filter((w) => w.length > 0 && w !== 'and');

export function suggestSubjects(
  designation: string | null | undefined,
  department: string | null | undefined,
  subjects: readonly { id: string; code: string; name: string }[],
): string[] {
  // The designation says what they teach; a department is broader (an EVS
  // teacher's is Science), so it is asked only when the designation names nothing.
  const fromDesignation = namedIn(designation, subjects);
  return fromDesignation.length > 0 ? fromDesignation : namedIn(department, subjects);
}

function namedIn(clue: string | null | undefined, subjects: readonly { id: string; code: string; name: string }[]): string[] {
  const text = new Set(clue ? words(clue) : []);
  if (text.size === 0) return [];
  const named = subjects.filter((s) => {
    const name = words(s.name);
    return name.length > 0 && name.every((w) => text.has(w));
  });
  // A language taught under the first-language subject.
  const byName = new Set(subjects.map((s) => s.name.toLowerCase()));
  const first = subjects.find((s) => /first language|language ?1|^lang ?1$/i.test(s.name) || /^lang ?1$/i.test(s.code));
  if (first && LANGUAGES.some((l) => text.has(l) && !byName.has(l)) && !named.includes(first)) named.push(first);
  const inside = (a: { name: string }, b: { name: string }) => {
    const wa = words(a.name);
    const wb = new Set(words(b.name));
    return wa.length < wb.size && wa.every((w) => wb.has(w));
  };
  return named.filter((s) => !named.some((o) => o !== s && inside(s, o))).map((s) => s.id);
}

export function classSummary(chosen: readonly string[], classes: readonly { id: string; name: string }[]): string {
  const picked = classes.map((k, i) => ({ k, i })).filter(({ k }) => chosen.includes(k.id));
  const runs: { k: { name: string }; i: number }[][] = [];
  for (const p of picked) {
    const last = runs.at(-1);
    if (last && last.at(-1)?.i === p.i - 1) last.push(p);
    else runs.push([p]);
  }
  const split = (name: string) => /^(.*?)(\d+)$/.exec(name);
  const items = runs.flatMap((run) =>
    run.length >= 3 ? [{ first: run[0]!.k.name, last: run.at(-1)!.k.name }] : run.map((p) => ({ first: p.k.name, last: null as string | null })),
  );
  let before = '';
  return items
    .map(({ first, last }) => {
      const a = split(first);
      const prefix = a?.[1] ?? '';
      // The prefix is written once for neighbours: "Grade 11, 12".
      let text = a && prefix && prefix === before ? (a[2] ?? first) : first;
      if (last) {
        const b = split(last);
        text += `-${a && b && a[1] === b[1] ? (b[2] ?? last) : last}`;
      }
      // After a range the prefix is said again: "Grade 1-3, Grade 11, 12", not "Grade 1-3, 11, 12".
      before = last ? '' : (a?.[1] ?? '');
      return text;
    })
    .join(', ');
}
