/**
 * Course authoring, as plain functions (S3-WEB-06, moved here by S4-PUB-06).
 *
 * Everything an authoring screen decides that is not drawing: how a flat
 * playlist reads as sections, how a lesson or a section moves, and whether a
 * price is a price. The school console (apps/console/src/lms) and the
 * marketplace's creator studio (apps/learn/src/studio) both build courses on
 * the same API, so they share these rather than each keeping a copy that
 * drifts.
 *
 * A section is a label on a lesson (migration 0091), and the order of the
 * lessons is the only structure: a section is a run of consecutive lessons with
 * the same title. So moving a section is moving a run, and nothing here has a
 * position number to get wrong - the API assigns 1..n from the list we send.
 */

/** What the API's PlaylistEntry carries that authoring reads. Structural, so no client type is needed. */
export interface PlaylistItem {
  contentItemId: string;
  position: number;
  title: string;
  kind: 'video' | 'notes' | 'question_bank' | 'pack' | 'checkpoint' | 'text' | 'quiz' | 'assignment';
  durationSeconds?: number | null;
  isRequired: boolean;
  lockedUntilPreviousComplete: boolean;
  sectionTitle?: string | null;
}

/** One lesson as the editor holds it: what the playlist PUT needs, plus what is drawn. */
export interface Lesson {
  contentItemId: string;
  title: string;
  kind: PlaylistItem['kind'];
  durationSeconds: number | null;
  isRequired: boolean;
  lockedUntilPreviousComplete: boolean;
  sectionTitle: string | null;
}

export interface Section {
  /** Null is the run of lessons that are in no section. */
  title: string | null;
  lessons: Lesson[];
}

export function lessonsOf(items: readonly PlaylistItem[]): Lesson[] {
  return [...items]
    .sort((a, b) => a.position - b.position)
    .map((i) => ({
      contentItemId: i.contentItemId,
      title: i.title,
      kind: i.kind,
      durationSeconds: i.durationSeconds ?? null,
      isRequired: i.isRequired,
      lockedUntilPreviousComplete: i.lockedUntilPreviousComplete,
      sectionTitle: i.sectionTitle ?? null,
    }));
}

/** The playlist as runs. Two neighbours with the same title are one section. */
export function sectionsOf(lessons: readonly Lesson[]): Section[] {
  const runs: Section[] = [];
  for (const lesson of lessons) {
    const last = runs[runs.length - 1];
    if (last && last.title === lesson.sectionTitle) last.lessons.push(lesson);
    else runs.push({ title: lesson.sectionTitle, lessons: [lesson] });
  }
  return runs;
}

const flat = (runs: readonly Section[]): Lesson[] => runs.flatMap((r) => r.lessons);

/** What the playlist PUT takes. Order is the list; no positions are sent. */
export function playlistBody(lessons: readonly Lesson[]) {
  return {
    items: lessons.map((l) => ({
      contentItemId: l.contentItemId,
      isRequired: l.isRequired,
      lockedUntilPreviousComplete: l.lockedUntilPreviousComplete,
      sectionTitle: l.sectionTitle,
    })),
  };
}

/**
 * The title that would be split across two runs, or null. The API refuses the
 * same thing; asking first saves a round trip and says it in the author's words.
 */
export function splitSection(lessons: readonly Lesson[]): string | null {
  const seen = new Set<string>();
  for (const run of sectionsOf(lessons)) {
    if (run.title === null) continue;
    if (seen.has(run.title)) return run.title;
    seen.add(run.title);
  }
  return null;
}

/** Move one section above or below its neighbour. A section at the edge stays where it is. */
export function moveSection(lessons: readonly Lesson[], index: number, by: -1 | 1): Lesson[] {
  return reorderSections(lessons, index, index + by);
}

/**
 * Move the section at `from` so it sits at `to` - what a drag drops. Either
 * index outside the runs leaves the playlist as it was.
 */
export function reorderSections(lessons: readonly Lesson[], from: number, to: number): Lesson[] {
  const runs = sectionsOf(lessons);
  if (from < 0 || from >= runs.length || to < 0 || to >= runs.length || from === to) return [...lessons];
  const next = [...runs];
  const [moving] = next.splice(from, 1);
  next.splice(to, 0, moving!);
  return flat(next);
}

/** Move a lesson within its own section; the edge of a section is the end of the move. */
export function moveLesson(lessons: readonly Lesson[], contentItemId: string, by: -1 | 1): Lesson[] {
  const at = lessons.findIndex((l) => l.contentItemId === contentItemId);
  const to = at + by;
  if (at < 0 || to < 0 || to >= lessons.length) return [...lessons];
  if (lessons[to]!.sectionTitle !== lessons[at]!.sectionTitle) return [...lessons];
  const next = [...lessons];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}

/**
 * Drop a lesson into a section at an index within it - what a drag across
 * sections does. The lesson takes the section's title. An index past the end
 * is the end; a section that does not exist yet starts at the end of the course.
 */
export function moveLessonTo(
  lessons: readonly Lesson[],
  contentItemId: string,
  sectionTitle: string | null,
  index: number,
): Lesson[] {
  const moving = lessons.find((l) => l.contentItemId === contentItemId);
  if (!moving) return [...lessons];
  const title = sectionTitle?.trim() || null;
  const rest = lessons.filter((l) => l.contentItemId !== contentItemId);
  const placed: Lesson = { ...moving, sectionTitle: title };
  const members: number[] = [];
  rest.forEach((l, i) => {
    if (l.sectionTitle === title) members.push(i);
  });
  const next = [...rest];
  if (members.length === 0) {
    next.push(placed);
    return next;
  }
  const clamped = Math.max(0, Math.min(index, members.length));
  const at = clamped === members.length ? members[members.length - 1]! + 1 : members[clamped]!;
  next.splice(at, 0, placed);
  return next;
}

/** Put a lesson in a section (new or existing) at its end, or in none with `null`. */
export function placeLesson(lessons: readonly Lesson[], contentItemId: string, title: string | null): Lesson[] {
  const wanted = title?.trim() || null;
  const moving = lessons.find((l) => l.contentItemId === contentItemId);
  if (!moving) return [...lessons];
  const rest = lessons.filter((l) => l.contentItemId !== contentItemId);
  const placed: Lesson = { ...moving, sectionTitle: wanted };
  return insertAtEndOfSection(rest, placed);
}

/** Add a lesson, at the end of its section. */
export function addLesson(lessons: readonly Lesson[], lesson: Lesson): Lesson[] {
  if (lessons.some((l) => l.contentItemId === lesson.contentItemId)) return [...lessons];
  return insertAtEndOfSection(lessons, { ...lesson, sectionTitle: lesson.sectionTitle?.trim() || null });
}

function insertAtEndOfSection(rest: readonly Lesson[], lesson: Lesson): Lesson[] {
  let last = -1;
  rest.forEach((l, i) => {
    if (l.sectionTitle === lesson.sectionTitle) last = i;
  });
  const next = [...rest];
  // A section that does not exist yet starts at the end of the course.
  next.splice(last === -1 ? next.length : last + 1, 0, lesson);
  return next;
}

export function removeLesson(lessons: readonly Lesson[], contentItemId: string): Lesson[] {
  return lessons.filter((l) => l.contentItemId !== contentItemId);
}

/** Rename a section. Renaming onto another section's title would merge two, so it is refused with false. */
export function renameSection(
  lessons: readonly Lesson[],
  from: string,
  to: string,
): { lessons: Lesson[]; ok: boolean } {
  const title = to.trim();
  if (!title) return { lessons: [...lessons], ok: false };
  if (title !== from && lessons.some((l) => l.sectionTitle === title)) {
    return { lessons: [...lessons], ok: false };
  }
  return { lessons: lessons.map((l) => (l.sectionTitle === from ? { ...l, sectionTitle: title } : l)), ok: true };
}

export function sameOrder(a: readonly Lesson[], b: readonly Lesson[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (l, i) =>
        l.contentItemId === b[i]!.contentItemId &&
        l.sectionTitle === b[i]!.sectionTitle &&
        l.isRequired === b[i]!.isRequired &&
        l.lockedUntilPreviousComplete === b[i]!.lockedUntilPreviousComplete,
    )
  );
}

/** A course's running time: 3725 seconds -> "1 h 2 min", 95 -> "2 min". Zero or nothing is null. */
export function runningTime(seconds: number | null | undefined): string | null {
  if (!seconds || seconds <= 0) return null;
  const minutes = Math.max(1, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

// -------------------------------------------------------------------- price

/** The API's own ceiling on the taxable value of one seat, in paise. */
export const MAX_PRICE_PAISE = 100_000_000;
export const MAX_GST_BP = 5000;

export type Parsed = { ok: true; value: number } | { ok: false; reason: 'empty' | 'format' | 'range' };

/** Whole rupees or rupees and paise, with an optional thousands comma: "499", "499.5", "1,499.00". */
export function parseRupees(text: string): Parsed {
  const clean = text.trim().replace(/^₹\s*/, '').replaceAll(',', '');
  if (clean === '') return { ok: false, reason: 'empty' };
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return { ok: false, reason: 'format' };
  const [whole, part = ''] = clean.split('.');
  const paise = Number(whole) * 100 + Number(part.padEnd(2, '0'));
  if (paise < 1 || paise > MAX_PRICE_PAISE) return { ok: false, reason: 'range' };
  return { ok: true, value: paise };
}

/** A percentage with up to two decimals, as basis points. `max` is in basis points. */
export function parsePercent(text: string, max: number): Parsed {
  const clean = text.trim().replace(/%$/, '').trim();
  if (clean === '') return { ok: false, reason: 'empty' };
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return { ok: false, reason: 'format' };
  const [whole, part = ''] = clean.split('.');
  const bp = Number(whole) * 100 + Number(part.padEnd(2, '0'));
  if (bp > max) return { ok: false, reason: 'range' };
  return { ok: true, value: bp };
}

export const isSac = (text: string): boolean => /^[0-9]{4,8}$/.test(text.trim());

/** GST on one seat, rounded half up, the way the API rounds it. */
export function taxOf(pricePaise: number, gstRateBp: number): number {
  return Math.floor((pricePaise * gstRateBp + 5000) / 10000);
}

/** Paise as rupees, Indian grouping: 5888200 -> "₹58,882.00". */
export function rupees(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const part = String(abs % 100).padStart(2, '0');
  const digits = String(whole);
  const head = digits.slice(0, -3);
  const grouped = (head ? head.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + digits.slice(-3);
  return `${sign}₹${grouped}.${part}`;
}

/** A basis-point figure as a percent a person would type: 1800 -> "18", 1250 -> "12.5". */
export function percentText(bp: number): string {
  return String(bp / 100);
}
