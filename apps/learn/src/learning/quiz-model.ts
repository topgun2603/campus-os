/**
 * A course quiz on the website (S4-PUB-15): the shapes the studio edits and
 * the player draws, and the checks the API makes (S4-API-32), made here first
 * so a teacher hears about a question with no right answer before saving.
 */

export const QUESTION_KINDS = ['single', 'multiple', 'true_false', 'short'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

/** A question as its author edits it - the API's own shape. */
export interface DraftQuestion {
  id: string;
  kind: QuestionKind;
  prompt: string;
  explanation: string;
  options: string[];
  correctOptions: number[];
  correctAnswer: boolean | null;
  acceptedAnswers: string[];
  points: number;
}

export interface DraftQuiz {
  version: number;
  passMarkPct: number;
  maxAttempts: number | null;
  shuffle: boolean;
  questions: DraftQuestion[];
}

export interface QuestionStat {
  id: string;
  attempts: number;
  right: number;
}

/** What a learner is shown: no key. */
export interface LearnerQuestion {
  id: string;
  kind: QuestionKind;
  prompt: string;
  options: { id: string; text: string }[];
  points: number;
}

export interface LearnerQuiz {
  version: number;
  passMarkPct: number;
  maxAttempts: number | null;
  attemptsUsed: number;
  attemptsLeft: number | null;
  best: { scorePct: number; passed: boolean } | null;
  questions: LearnerQuestion[];
}

export type QuizAnswer = string | string[] | boolean;

export interface RevealedQuestion {
  id: string;
  right: boolean;
  yourAnswer: QuizAnswer | null;
  correctOptions: string[];
  correctAnswer: boolean | null;
  acceptedAnswers: string[];
  explanation: string | null;
}

export interface QuizResult {
  attemptId: string;
  scorePct: number;
  earned: number;
  total: number;
  passed: boolean;
  attemptsLeft: number | null;
  questions: RevealedQuestion[];
}

const newId = (): string => `q${Math.random().toString(36).slice(2, 10)}`;

export function blankQuestion(kind: QuestionKind = 'single'): DraftQuestion {
  return {
    id: newId(),
    kind,
    prompt: '',
    explanation: '',
    options: kind === 'single' || kind === 'multiple' ? ['', ''] : [],
    correctOptions: [],
    correctAnswer: kind === 'true_false' ? true : null,
    acceptedAnswers: kind === 'short' ? [''] : [],
    points: 1,
  };
}

/** A question switched to another type, keeping what still fits. */
export function retype(q: DraftQuestion, kind: QuestionKind): DraftQuestion {
  const blank = blankQuestion(kind);
  const choice = kind === 'single' || kind === 'multiple';
  return {
    ...blank,
    id: q.id,
    prompt: q.prompt,
    explanation: q.explanation,
    points: q.points,
    options: choice && q.options.length >= 2 ? q.options : blank.options,
    correctOptions: choice ? (kind === 'single' ? q.correctOptions.slice(0, 1) : q.correctOptions) : [],
  };
}

/** What is wrong with a question, in the studio's words; null when nothing. */
export function questionProblem(q: DraftQuestion): string | null {
  if (!q.prompt.trim()) return 'prompt';
  if (q.prompt.length > 2000) return 'promptLong';
  if (q.kind === 'single' || q.kind === 'multiple') {
    const filled = q.options.map((o) => o.trim());
    if (filled.length < 2 || filled.some((o) => !o)) return 'options';
    if (filled.length > 10) return 'tooManyOptions';
    if (q.correctOptions.length === 0) return 'noRight';
    if (q.kind === 'single' && q.correctOptions.length !== 1) return 'oneRight';
  }
  if (q.kind === 'true_false' && typeof q.correctAnswer !== 'boolean') return 'trueFalse';
  if (q.kind === 'short' && q.acceptedAnswers.filter((a) => a.trim()).length === 0) return 'accepted';
  return null;
}

/** The quiz as the API takes it: options trimmed, empty accepted answers dropped. */
export function toPayload(quiz: DraftQuiz): Record<string, unknown> {
  return {
    passMarkPct: quiz.passMarkPct,
    maxAttempts: quiz.maxAttempts,
    shuffle: quiz.shuffle,
    questions: quiz.questions.map((q) => ({
      id: q.id,
      kind: q.kind,
      prompt: q.prompt.trim(),
      explanation: q.explanation.trim() || null,
      options: q.kind === 'single' || q.kind === 'multiple' ? q.options.map((o) => o.trim()) : undefined,
      correctOptions: q.kind === 'single' || q.kind === 'multiple' ? q.correctOptions : undefined,
      correctAnswer: q.kind === 'true_false' ? q.correctAnswer : undefined,
      acceptedAnswers: q.kind === 'short' ? q.acceptedAnswers.map((a) => a.trim()).filter(Boolean) : undefined,
      points: q.points,
    })),
  };
}

// ----------------------------------------------------------------- readers

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const kindOf = (v: unknown): QuestionKind | null => QUESTION_KINDS.find((k) => k === v) ?? null;
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function readDraftQuiz(raw: unknown): DraftQuiz {
  const r = rec(raw);
  return {
    version: num(r['version']),
    passMarkPct: num(r['passMarkPct'], 60),
    maxAttempts: typeof r['maxAttempts'] === 'number' ? r['maxAttempts'] : null,
    shuffle: r['shuffle'] === true,
    questions: list(r['questions']).flatMap((x) => {
      const q = rec(x);
      const kind = kindOf(q['kind']);
      if (!kind) return [];
      return [
        {
          id: str(q['id']) || newId(),
          kind,
          prompt: str(q['prompt']),
          explanation: str(q['explanation']),
          options: list(q['options']).map(str),
          correctOptions: list(q['correctOptions']).filter((n): n is number => typeof n === 'number'),
          correctAnswer: typeof q['correctAnswer'] === 'boolean' ? q['correctAnswer'] : null,
          acceptedAnswers: list(q['acceptedAnswers']).map(str),
          points: num(q['points'], 1),
        },
      ];
    }),
  };
}

export function readLearnerQuiz(raw: unknown): LearnerQuiz {
  const r = rec(raw);
  const best = rec(r['best']);
  return {
    version: num(r['version']),
    passMarkPct: num(r['passMarkPct'], 60),
    maxAttempts: typeof r['maxAttempts'] === 'number' ? r['maxAttempts'] : null,
    attemptsUsed: num(r['attemptsUsed']),
    attemptsLeft: typeof r['attemptsLeft'] === 'number' ? r['attemptsLeft'] : null,
    best: r['best'] ? { scorePct: num(best['scorePct']), passed: best['passed'] === true } : null,
    questions: list(r['questions']).flatMap((x) => {
      const q = rec(x);
      const kind = kindOf(q['kind']);
      if (!kind || !str(q['id'])) return [];
      return [
        {
          id: str(q['id']),
          kind,
          prompt: str(q['prompt']),
          options: list(q['options']).map((o) => ({ id: str(rec(o)['id']), text: str(rec(o)['text']) })),
          points: num(q['points'], 1),
        },
      ];
    }),
  };
}

export function readQuizResult(raw: unknown): QuizResult | null {
  const r = rec(raw);
  if (!str(r['attemptId'])) return null;
  return {
    attemptId: str(r['attemptId']),
    scorePct: num(r['scorePct']),
    earned: num(r['earned']),
    total: num(r['total']),
    passed: r['passed'] === true,
    attemptsLeft: typeof r['attemptsLeft'] === 'number' ? r['attemptsLeft'] : null,
    questions: list(r['questions']).map((x) => {
      const q = rec(x);
      const your = q['yourAnswer'];
      return {
        id: str(q['id']),
        right: q['right'] === true,
        yourAnswer: typeof your === 'string' || typeof your === 'boolean' || Array.isArray(your) ? (your as QuizAnswer) : null,
        correctOptions: list(q['correctOptions']).map(str),
        correctAnswer: typeof q['correctAnswer'] === 'boolean' ? q['correctAnswer'] : null,
        acceptedAnswers: list(q['acceptedAnswers']).map(str),
        explanation: typeof q['explanation'] === 'string' ? q['explanation'] : null,
      };
    }),
  };
}

/** Whether every question has an answer worth sending. */
export function answeredAll(questions: LearnerQuestion[], answers: Record<string, QuizAnswer>): boolean {
  return questions.every((q) => {
    const a = answers[q.id];
    if (q.kind === 'multiple') return Array.isArray(a) && a.length > 0;
    if (q.kind === 'short') return typeof a === 'string' && a.trim().length > 0;
    return a !== undefined;
  });
}
