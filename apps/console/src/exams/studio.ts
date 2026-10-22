import type { ScreenStatus } from '../components/index.js';
import type { Strings } from '../i18n/strings.js';
import type {
  BankItem,
  Difficulty,
  ExamSummary,
  MarkSheet,
  PaperDetail,
  PaperItem,
  PaperSummary,
  QuestionType,
} from './exams.source.js';

/**
 * The Exam Studio's arithmetic, apart from its drawing.
 *
 * Everything here is a function of what the API returned, so each rule can be
 * held in a test without mounting a screen: which of the five states it is in,
 * what a question's tags say, how far the paper is from its blueprint, and
 * what still stands between it and the HOD's signature.
 */

// ----------------------------------------------------------------- steps

/**
 * The handoff's five steps, in its order.
 *
 * "Blueprint in, draft out; the teacher swaps, rewords and locks before HOD
 * sign-off" - and then the marks. The keys are the screen's; the words are in
 * the strings table, so Hindi gets the same five steps.
 */
export const STEPS = ['blueprint', 'draft', 'review', 'approve', 'grade'] as const;
export type StepKey = (typeof STEPS)[number];
export const STEP_COUNT = STEPS.length;

/** 1-based, as the screen prints it - "STEP 2 OF 5". Out-of-range steps land on the nearest real one. */
export function stepAt(n: number): StepKey {
  const index = Math.min(STEP_COUNT, Math.max(1, Math.trunc(n) || 1)) - 1;
  return STEPS[index] ?? 'blueprint';
}

export const QUESTION_TYPES: readonly QuestionType[] = ['mcq', 'short', 'long', 'case'];
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

// ------------------------------------------------------------ permissions

/**
 * The strongest level held on exams_grading.
 *
 * Undefined with no modules context - a test, or a context that failed to
 * load - and then everything is offered and the API is the boundary, the
 * same rule `Gated` follows. Null means the module is not held at all.
 */
export type ExamsLevel = 'R' | 'W' | 'A' | null | undefined;

export function levelOf(
  modules: { readonly modules: readonly { readonly key: string; readonly level: string }[] } | null,
): ExamsLevel {
  if (!modules) return undefined;
  const level = modules.modules.find((m) => m.key === 'exams_grading')?.level;
  return level === 'R' || level === 'W' || level === 'A' ? level : null;
}

/** Whether to offer setting papers and putting questions on them. W, as the matrix's class teacher holds. */
export const canSet = (level: ExamsLevel): boolean => level === undefined || level === 'W' || level === 'A';

/**
 * Whether to offer the HOD's controls: approve a bank question, return or
 * sign off a paper.
 *
 * A at exams_grading is necessary and not sufficient - the HOD of Science
 * cannot seal Maths - and the rest is the server's to decide (ExamReach).
 * The screen offers the button and shows the refusal in the server's words.
 */
export const canSign = (level: ExamsLevel): boolean => level === undefined || level === 'A';

// ------------------------------------------------------------- the items

export type ItemSource = 'bank' | 'teacher_written' | 'ai_drafted';

/** A question on a paper, with what the bank knows about it. */
export interface TaggedItem {
  readonly item: PaperItem;
  /** The bank's row, when the question came from the bank and the bank was readable. */
  readonly bank: BankItem | null;
  readonly source: ItemSource;
  readonly chapter: string | null;
  readonly difficulty: Difficulty | null;
  readonly questionType: QuestionType | null;
  readonly bloomLevel: number | null;
  /** A bank question nobody has approved: the sign-off trigger refuses it. */
  readonly awaitingApproval: boolean;
  /** A model's question no named person has confirmed: the sign-off trigger refuses it too. */
  readonly unconfirmed: boolean;
}

const asSource = (origin: string): ItemSource =>
  origin === 'bank' || origin === 'ai_drafted' ? origin : 'teacher_written';

const asDifficulty = (value: string | undefined): Difficulty | null =>
  value === 'easy' || value === 'medium' || value === 'hard' ? value : null;

const asType = (value: string | undefined): QuestionType | null =>
  value === 'mcq' || value === 'short' || value === 'long' || value === 'case' ? value : null;

/**
 * Each question with its tags.
 *
 * A paper item carries its words and its marks; its chapter, difficulty, type
 * and Bloom level are the bank's, so they are joined here from the subject's
 * bank. A question typed onto the paper has none of them and says so with
 * nulls - an invented "Medium" would move the difficulty mix the screen draws
 * beside it.
 */
export function tagItems(items: readonly PaperItem[], bank: readonly BankItem[] | null): TaggedItem[] {
  const byId = new Map((bank ?? []).map((b) => [b.id, b] as const));
  return items.map((item) => {
    const row = item.bankItemId ? (byId.get(item.bankItemId) ?? null) : null;
    const source = asSource(item.origin);
    return {
      item,
      bank: row,
      source,
      chapter: row?.chapter ?? null,
      difficulty: asDifficulty(row?.difficulty),
      questionType: asType(row?.questionType),
      bloomLevel: row?.bloomLevel ?? null,
      awaitingApproval: row !== null && row.reviewState !== 'approved',
      unconfirmed: source === 'ai_drafted' && !item.confirmedBy,
    };
  });
}

/*
 * Labels for the API's enum strings. The contract types them as plain
 * strings, so an unknown value is printed as itself rather than cast into a
 * key it is not.
 */
export function difficultyLabel(t: Strings, value: string): string {
  const known = asDifficulty(value);
  return known ? t.exams.difficulty[known] : value;
}

export function typeLabel(t: Strings, value: string): string {
  const known = asType(value);
  return known ? t.exams.types[known] : value;
}

const PAPER_STATUSES = ['draft', 'in_review', 'signed_off', 'withdrawn'] as const;
export function statusLabel(t: Strings, value: string): string {
  const known = PAPER_STATUSES.find((s) => s === value);
  return known ? t.exams.status[known] : value;
}

const MARK_STATUSES = ['entering', 'submitted', 'signed_off', 'published'] as const;
export function marksStatusLabel(t: Strings, value: string): string {
  const known = MARK_STATUSES.find((s) => s === value);
  return known ? t.exams.marksStatus[known] : value;
}

export type PaperFilter = 'all' | 'model' | 'hard' | 'locked';
export const PAPER_FILTERS: readonly PaperFilter[] = ['all', 'model', 'hard', 'locked'];

/** The prototype's four chips: All, AI generated, Hard, Locked. */
export function filterItems(items: readonly TaggedItem[], filter: PaperFilter): TaggedItem[] {
  switch (filter) {
    case 'model':
      return items.filter((i) => i.source === 'ai_drafted');
    case 'hard':
      return items.filter((i) => i.difficulty === 'hard');
    case 'locked':
      return items.filter((i) => i.item.locked);
    default:
      return [...items];
  }
}

/**
 * How many of the paper's questions were swapped in for a bank item.
 *
 * The API's `swappedFromBankItemId` (S3-API-14): the bank item a swap replaced.
 * A typed question swapped for a bank item replaced no bank item, so it has
 * nothing to point at and is not counted - the column is the only record the
 * paper keeps, and the count says what the column says rather than guessing.
 * Counted over the whole paper, not the filter, as the prototype does.
 */
export function swappedCount(items: readonly TaggedItem[]): number {
  return items.filter((i) => i.item.swappedFromBankItemId != null).length;
}

// ----------------------------------------------------------- the blueprint

export interface MixBand {
  readonly band: Difficulty;
  /** The blueprint's percentage. */
  readonly target: number;
  /** The paper's, by marks, over the questions whose difficulty is known. Null before there are any. */
  readonly actual: number | null;
}

/**
 * The difficulty mix, wanted and got.
 *
 * By marks rather than by count, because the blueprint is a share of the
 * paper and a 1-mark MCQ is not the same share as a 5-mark proof. Questions
 * with no known difficulty - typed, or from a bank the caller could not read -
 * are left out of the denominator and counted separately, so the bars are
 * honest about what they cover.
 */
export function difficultyMix(
  paper: Pick<PaperDetail, 'easyPct' | 'mediumPct' | 'hardPct'>,
  items: readonly TaggedItem[],
): { bands: MixBand[]; unknownMarks: number } {
  const marks: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
  let known = 0;
  let unknownMarks = 0;
  for (const i of items) {
    if (i.difficulty) {
      marks[i.difficulty] += i.item.marks;
      known += i.item.marks;
    } else {
      unknownMarks += i.item.marks;
    }
  }
  const target: Record<Difficulty, number> = {
    easy: paper.easyPct,
    medium: paper.mediumPct,
    hard: paper.hardPct,
  };
  return {
    bands: DIFFICULTIES.map((band) => ({
      band,
      target: target[band],
      actual: known > 0 ? Math.round((marks[band] / known) * 100) : null,
    })),
    unknownMarks,
  };
}

/** The chapter weightage, wanted and got, by marks. Empty when the blueprint does not constrain chapters. */
export function chapterMix(
  paper: Pick<PaperDetail, 'chapterWeightage'>,
  items: readonly TaggedItem[],
): { chapter: string; target: number; actual: number | null }[] {
  const weightage = paper.chapterWeightage ?? {};
  const chapters = Object.keys(weightage);
  if (chapters.length === 0) return [];
  const marks = new Map<string, number>();
  let known = 0;
  for (const i of items) {
    if (!i.chapter) continue;
    marks.set(i.chapter, (marks.get(i.chapter) ?? 0) + i.item.marks);
    known += i.item.marks;
  }
  const extra = [...marks.keys()].filter((c) => !(c in weightage));
  return [...chapters, ...extra].map((chapter) => ({
    chapter,
    target: weightage[chapter] ?? 0,
    actual: known > 0 ? Math.round(((marks.get(chapter) ?? 0) / known) * 100) : null,
  }));
}

/**
 * How closely the paper keeps to its blueprint, 0-100.
 *
 * The handoff's "Blueprint match 96%". One hundred less half the summed gap
 * between wanted and got - the share of marks that would have to move to make
 * the two agree - for the difficulty mix, averaged with the same measure for
 * chapters where the blueprint names them. Null before any question has a
 * known difficulty, because a match against nothing is not 0% or 100%, it is
 * not yet a number.
 */
export function blueprintMatch(paper: PaperDetail, items: readonly TaggedItem[]): number | null {
  const { bands } = difficultyMix(paper, items);
  if (bands.some((b) => b.actual === null)) return null;
  const gap = (rows: { target: number; actual: number | null }[]) =>
    rows.reduce((sum, r) => sum + Math.abs((r.actual ?? 0) - r.target), 0) / 2;
  const distances = [gap(bands)];
  const chapters = chapterMix(paper, items);
  if (chapters.length && chapters.some((c) => c.actual !== null)) distances.push(gap(chapters));
  const mean = distances.reduce((a, b) => a + b, 0) / distances.length;
  return Math.max(0, Math.round(100 - mean));
}

// ------------------------------------------------------------- the gate

/**
 * What stands between this paper and the HOD's signature.
 *
 * The same three conditions 0033's seal trigger refuses on - a model's
 * question nobody confirmed, a bank question nobody approved, marks that do
 * not add up to the blueprint - counted here so the screen can say so before
 * anybody presses the button. The trigger stays the authority: this reads
 * only what the caller can see, and the server's refusal is shown as written.
 */
export interface SignOffGate {
  readonly unconfirmed: number;
  readonly unapproved: number;
  /** Blueprint total less the questions' marks: positive is short, negative is over. */
  readonly marksGap: number;
  readonly clear: boolean;
}

export function signOffGate(paper: Pick<PaperDetail, 'totalMarks' | 'itemMarks'>, items: readonly TaggedItem[]): SignOffGate {
  const unconfirmed = items.filter((i) => i.unconfirmed).length;
  const unapproved = items.filter((i) => i.awaitingApproval).length;
  const marksGap = paper.totalMarks - paper.itemMarks;
  return { unconfirmed, unapproved, marksGap, clear: unconfirmed === 0 && unapproved === 0 && marksGap === 0 };
}

/** Whether questions can still change: a draft, and only a draft. */
export const editable = (paper: Pick<PaperSummary, 'status'>): boolean => paper.status === 'draft';

/** The first paper worth opening when an exam is chosen: the newest live one of the first subject. */
export function defaultPaper(papers: readonly PaperSummary[]): PaperSummary | null {
  const live = papers.filter((p) => p.status !== 'withdrawn');
  return live[0] ?? papers[0] ?? null;
}

/** Bank questions that could replace this one: same chapter where known, not already on the paper, not retired. */
export function swapCandidates(
  target: TaggedItem,
  bank: readonly BankItem[],
  onPaper: readonly TaggedItem[],
): BankItem[] {
  const used = new Set(onPaper.map((i) => i.item.bankItemId).filter(Boolean));
  return bank
    .filter((b) => b.reviewState !== 'retired' && !used.has(b.id))
    .filter((b) => !target.chapter || b.chapter === target.chapter)
    .sort(
      (a, b) =>
        Number(b.difficulty === target.difficulty) - Number(a.difficulty === target.difficulty) ||
        Number(b.marks === target.item.marks) - Number(a.marks === target.item.marks),
    );
}

/** Bank questions that could be added: anything not retired and not already on the paper. */
export function addCandidates(bank: readonly BankItem[], onPaper: readonly TaggedItem[]): BankItem[] {
  const used = new Set(onPaper.map((i) => i.item.bankItemId).filter(Boolean));
  return bank.filter((b) => b.reviewState !== 'retired' && !used.has(b.id));
}

// ------------------------------------------------------------- the form

export interface BlueprintDraft {
  subjectId: string;
  setLabel: string;
  totalMarks: string;
  durationMinutes: string;
  easyPct: string;
  mediumPct: string;
  hardPct: string;
  chapters: { name: string; pct: string }[];
  questionTypes: QuestionType[];
}

export const EMPTY_BLUEPRINT: BlueprintDraft = {
  subjectId: '',
  setLabel: 'A',
  totalMarks: '80',
  durationMinutes: '180',
  // The handoff's 30/50/20, which is also the database's default.
  easyPct: '30',
  mediumPct: '50',
  hardPct: '20',
  chapters: [],
  questionTypes: [...QUESTION_TYPES],
};

export type BlueprintProblem =
  | 'subject'
  | 'marks'
  | 'duration'
  | 'mixRange'
  | 'mixSum'
  | 'chapterName'
  | 'chapterSum'
  | 'types';

const whole = (value: string): number | null => (/^\d+$/.test(value.trim()) ? Number(value.trim()) : null);

/**
 * What is wrong with the blueprint, before it is sent.
 *
 * The same rules 0033 holds as CHECKs - a mix summing to 100, a weightage
 * empty or summing to 100, at least one question type - so a teacher is told
 * at the field rather than by a 422 after the press. The server still holds
 * them; this only saves a round trip.
 */
export function blueprintProblems(draft: BlueprintDraft): BlueprintProblem[] {
  const problems: BlueprintProblem[] = [];
  if (!draft.subjectId) problems.push('subject');
  const marks = whole(draft.totalMarks);
  if (marks === null || marks < 1 || marks > 1000) problems.push('marks');
  const minutes = whole(draft.durationMinutes);
  if (minutes === null || minutes < 1 || minutes > 600) problems.push('duration');
  const mix = [draft.easyPct, draft.mediumPct, draft.hardPct].map(whole);
  if (mix.some((v) => v === null || v > 100)) problems.push('mixRange');
  else if (mix.reduce<number>((a, b) => a + (b ?? 0), 0) !== 100) problems.push('mixSum');
  const named = draft.chapters.filter((c) => c.name.trim() || c.pct.trim());
  if (named.some((c) => !c.name.trim() || whole(c.pct) === null)) problems.push('chapterName');
  else if (named.length && named.reduce((a, c) => a + (whole(c.pct) ?? 0), 0) !== 100) problems.push('chapterSum');
  if (draft.questionTypes.length === 0) problems.push('types');
  return problems;
}

/** The blueprint as the API takes it. Call only when there are no problems. */
export function blueprintBody(draft: BlueprintDraft) {
  const named = draft.chapters.filter((c) => c.name.trim());
  return {
    subjectId: draft.subjectId,
    setLabel: draft.setLabel,
    totalMarks: Number(draft.totalMarks),
    durationMinutes: Number(draft.durationMinutes),
    easyPct: Number(draft.easyPct),
    mediumPct: Number(draft.mediumPct),
    hardPct: Number(draft.hardPct),
    chapterWeightage: named.length
      ? Object.fromEntries(named.map((c) => [c.name.trim(), Number(c.pct)]))
      : undefined,
    questionTypes: [...draft.questionTypes],
  };
}

// ------------------------------------------------------------ the states

/** Which of the five states the studio is in, from the exam list. Exported so each can be held in a test. */
export function studioStatus({
  t,
  exams,
  failure,
  offline,
  roles,
  setter,
  onRetry,
  onSchedule,
}: {
  t: Strings;
  exams: readonly ExamSummary[] | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  setter: boolean;
  onRetry: () => void;
  onSchedule: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return {
        kind: 'noPermission',
        module: t.exams.module,
        roles: [...roles],
        // The API records a refusal when it refuses. Nothing is left to send.
        onRefused: () => undefined,
      };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.exams.listOffline : t.exams.listFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!exams) return { kind: 'loading' };
  if (exams.length === 0) {
    return setter
      ? { kind: 'empty', what: t.exams.noExams, action: t.exams.schedule, onAction: onSchedule, note: t.exams.noExamsNote }
      : { kind: 'empty', what: t.exams.noExams, action: t.exams.refresh, onAction: onRetry, note: t.exams.noExamsReader };
  }
  return { kind: 'ready' };
}

/** The same question for one paper, which fails on its own: a teacher may see the exam and not this subject's paper. */
export function paperStatus({
  t,
  paper,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  paper: PaperDetail | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.exams.paperModule, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.exams.paperOffline : t.exams.paperFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  return paper ? { kind: 'ready' } : { kind: 'loading' };
}

/** How many children have a mark or an absence on the sheet, of how many. */
export function marksEntered(sheet: Pick<MarkSheet, 'rows'>): { entered: number; of: number } {
  return { entered: sheet.rows.filter((r) => r.entered).length, of: sheet.rows.length };
}

/** `=== false`: a renderer with no browser is not offline. */
export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}
