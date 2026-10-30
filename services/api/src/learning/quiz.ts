/**
 * A course quiz's rules (S4-API-32): what a quiz may be, what a learner is
 * shown, how an attempt is marked, and what is revealed after it.
 *
 * Pure, so each is tested on its own. The one rule everything here keeps:
 * **the key is the server's.** The learner's view carries no right answer,
 * no explanation and nothing that orders the right option first; the result
 * reveals them only for an attempt already handed in.
 */

export const QUESTION_KINDS = ['single', 'multiple', 'true_false', 'short'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export const MAX_QUESTIONS = 100;
const MAX_OPTIONS = 10;
const MAX_ACCEPTED = 20;
const OPTION_IDS = 'abcdefghij';

export interface QuizOption {
  id: string;
  text: string;
}

/** A question as it is kept, key and all. */
export interface QuizQuestion {
  id: string;
  kind: QuestionKind;
  prompt: string;
  explanation: string | null;
  options: QuizOption[];
  /** single / multiple: option ids. true_false: the answer. short: the accepted answers. */
  correct: string[] | boolean;
  points: number;
}

export interface QuizRules {
  passMarkBp: number;
  maxAttempts: number | null;
  shuffle: boolean;
}

/** What an author sends: options as words, the right ones by position. */
export interface QuestionInput {
  id?: unknown;
  kind?: unknown;
  prompt?: unknown;
  explanation?: unknown;
  options?: unknown;
  correctOptions?: unknown;
  correctAnswer?: unknown;
  acceptedAnswers?: unknown;
  points?: unknown;
}

export class QuizProblem extends Error {
  constructor(
    readonly question: number | null,
    message: string,
  ) {
    super(question === null ? message : `Question ${question + 1}: ${message}`);
  }
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/[ \t]+/g, ' ');
  return s.length > 0 && s.length <= max ? s : null;
};

/** Every question checked and given ids; a QuizProblem names the first one wrong. */
export function validateQuestions(input: unknown): QuizQuestion[] {
  if (!Array.isArray(input) || input.length === 0) throw new QuizProblem(null, 'A quiz needs at least one question.');
  if (input.length > MAX_QUESTIONS) throw new QuizProblem(null, `A quiz has at most ${MAX_QUESTIONS} questions.`);
  const seen = new Set<string>();
  return input.map((raw: QuestionInput, i): QuizQuestion => {
    const kind = QUESTION_KINDS.find((k) => k === raw?.kind);
    if (!kind) throw new QuizProblem(i, 'choose a question type.');
    const prompt = text(raw.prompt, 2000);
    if (!prompt) throw new QuizProblem(i, 'write the question.');
    const explanation = raw.explanation === undefined || raw.explanation === null || raw.explanation === '' ? null : text(raw.explanation, 2000);
    if (raw.explanation && !explanation) throw new QuizProblem(i, 'the explanation is at most 2,000 characters.');
    const points = raw.points === undefined ? 1 : raw.points;
    if (typeof points !== 'number' || !Number.isInteger(points) || points < 1 || points > 10) {
      throw new QuizProblem(i, 'points are a whole number from 1 to 10.');
    }
    // An id the author's tool kept, so per-question results follow an edit; else a new one.
    let id = typeof raw.id === 'string' && /^[a-z0-9]{1,16}$/.test(raw.id) ? raw.id : '';
    while (!id || seen.has(id)) id = `q${Math.random().toString(36).slice(2, 10)}`;
    seen.add(id);

    if (kind === 'true_false') {
      if (typeof raw.correctAnswer !== 'boolean') throw new QuizProblem(i, 'say whether the statement is true or false.');
      return { id, kind, prompt, explanation, options: [], correct: raw.correctAnswer, points };
    }
    if (kind === 'short') {
      const accepted = Array.isArray(raw.acceptedAnswers) ? raw.acceptedAnswers.map((a) => text(a, 200)) : [];
      if (accepted.length === 0 || accepted.length > MAX_ACCEPTED || accepted.some((a) => a === null)) {
        throw new QuizProblem(i, `give between 1 and ${MAX_ACCEPTED} accepted answers, each at most 200 characters.`);
      }
      // Kept as the author typed them; compared as normaliseAnswer reads them.
      const kept = (accepted as string[]).filter((a, n, all) => all.findIndex((b) => normaliseAnswer(b) === normaliseAnswer(a)) === n);
      return { id, kind, prompt, explanation, options: [], correct: kept, points };
    }
    const options = Array.isArray(raw.options) ? raw.options.map((o) => text(o, 500)) : [];
    if (options.length < 2 || options.length > MAX_OPTIONS || options.some((o) => o === null)) {
      throw new QuizProblem(i, `give between 2 and ${MAX_OPTIONS} options, each at most 500 characters.`);
    }
    const picks = Array.isArray(raw.correctOptions) ? raw.correctOptions : [];
    const valid = picks.every((p) => typeof p === 'number' && Number.isInteger(p) && p >= 0 && p < options.length);
    const unique = [...new Set(picks as number[])].sort((a, b) => a - b);
    if (!valid || unique.length === 0) throw new QuizProblem(i, 'mark the right answer.');
    if (kind === 'single' && unique.length !== 1) throw new QuizProblem(i, 'a one-answer question has exactly one right answer.');
    return {
      id,
      kind,
      prompt,
      explanation,
      options: (options as string[]).map((o, n) => ({ id: OPTION_IDS[n] as string, text: o })),
      correct: unique.map((n) => OPTION_IDS[n] as string),
      points,
    };
  });
}

/** A typed answer as it is compared: case, spacing, a trailing full stop and Unicode forms do not count. */
export function normaliseAnswer(s: string): string {
  return s.normalize('NFKC').trim().replace(/\s+/g, ' ').replace(/[.。]$/, '').toLowerCase();
}

// ------------------------------------------------------------- the learner

export interface LearnerQuestion {
  id: string;
  kind: QuestionKind;
  prompt: string;
  options: QuizOption[];
  points: number;
}

/** What a learner is shown: no key, no explanations; shuffled when the author asked. */
export function learnerView(questions: QuizQuestion[], shuffle: boolean, random: () => number = Math.random): LearnerQuestion[] {
  const view = questions.map((q) => ({
    id: q.id,
    kind: q.kind,
    prompt: q.prompt,
    options: shuffle ? shuffled(q.options, random) : q.options.map((o) => ({ ...o })),
    points: q.points,
  }));
  return shuffle ? shuffled(view, random) : view;
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

// ---------------------------------------------------------------- marking

export type Answer = string | string[] | boolean | null;

export interface Marked {
  marks: Record<string, boolean>;
  earned: number;
  total: number;
  scoreBp: number;
  passed: boolean;
}

/** Marks an attempt against the key. An unanswered or malformed answer is wrong, never an error. */
export function markAttempt(questions: QuizQuestion[], answers: Record<string, Answer>, passMarkBp: number): Marked {
  const marks: Record<string, boolean> = {};
  let earned = 0;
  let total = 0;
  for (const q of questions) {
    total += q.points;
    const a = answers[q.id];
    let right = false;
    if (q.kind === 'true_false') right = typeof a === 'boolean' && a === q.correct;
    else if (q.kind === 'short') right = typeof a === 'string' && (q.correct as string[]).some((c) => normaliseAnswer(c) === normaliseAnswer(a));
    else if (q.kind === 'single') right = typeof a === 'string' && (q.correct as string[]).length === 1 && a === (q.correct as string[])[0];
    else if (q.kind === 'multiple' && Array.isArray(a) && a.every((x) => typeof x === 'string')) {
      const want = new Set(q.correct as string[]);
      const got = new Set(a);
      right = got.size === want.size && [...got].every((x) => want.has(x));
    }
    marks[q.id] = right;
    if (right) earned += q.points;
  }
  const scoreBp = total === 0 ? 0 : Math.floor((earned * 10000) / total);
  return { marks, earned, total, scoreBp, passed: scoreBp >= passMarkBp };
}

/** After an attempt: each question's result, the right answer and the explanation. */
export interface RevealedQuestion {
  id: string;
  right: boolean;
  yourAnswer: Answer;
  correctOptions: string[];
  correctAnswer: boolean | null;
  acceptedAnswers: string[];
  explanation: string | null;
}

export function reveal(questions: QuizQuestion[], answers: Record<string, Answer>, marks: Record<string, boolean>): RevealedQuestion[] {
  return questions.map((q) => ({
    id: q.id,
    right: marks[q.id] === true,
    yourAnswer: answers[q.id] ?? null,
    correctOptions: q.kind === 'single' || q.kind === 'multiple' ? (q.correct as string[]) : [],
    correctAnswer: q.kind === 'true_false' ? (q.correct as boolean) : null,
    acceptedAnswers: q.kind === 'short' ? (q.correct as string[]) : [],
    explanation: q.explanation,
  }));
}

/** Only the answers to this quiz's questions, each in a shape it could be; the rest dropped. */
export function cleanAnswers(questions: QuizQuestion[], raw: unknown): Record<string, Answer> {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: Record<string, Answer> = {};
  for (const q of questions) {
    const a = r[q.id];
    if (q.kind === 'true_false' && typeof a === 'boolean') out[q.id] = a;
    else if ((q.kind === 'single' || q.kind === 'short') && typeof a === 'string' && a.length <= 500) out[q.id] = a;
    else if (q.kind === 'multiple' && Array.isArray(a) && a.length <= MAX_OPTIONS && a.every((x) => typeof x === 'string' && x.length <= 4)) {
      out[q.id] = [...new Set(a as string[])];
    }
  }
  return out;
}

/** A question back in the author's shape, for the builder to edit. */
export function toInput(q: QuizQuestion): Required<Omit<QuestionInput, 'correctOptions' | 'correctAnswer' | 'acceptedAnswers' | 'options'>> & {
  options: string[];
  correctOptions: number[];
  correctAnswer: boolean | null;
  acceptedAnswers: string[];
} {
  return {
    id: q.id,
    kind: q.kind,
    prompt: q.prompt,
    explanation: q.explanation,
    options: q.options.map((o) => o.text),
    correctOptions: Array.isArray(q.correct) && (q.kind === 'single' || q.kind === 'multiple') ? q.correct.map((c) => OPTION_IDS.indexOf(c)) : [],
    correctAnswer: q.kind === 'true_false' ? (q.correct as boolean) : null,
    acceptedAnswers: q.kind === 'short' ? (q.correct as string[]) : [],
    points: q.points,
  };
}
