/**
 * A quiz, as a learner answers it and as its result reads (S4-PUB-15). Pure:
 * the player and the studio's preview both draw these, so a teacher sees
 * exactly what a learner will. Nothing here knows the key; a result brings
 * its own, for an attempt already handed in.
 */
import { Check, CircleCheck, CircleX, RotateCcw, Trophy, X } from 'lucide-react';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import type { LearnerQuestion, QuizAnswer, QuizResult } from './quiz-model.ts';

export interface QuizWords {
  quizTrue: string;
  quizFalse: string;
  quizTypeAnswer: string;
  quizChooseSeveral: string;
  quizChooseOne: string;
  quizPoints: (n: number) => string;
  quizQuestionN: (n: number, of: number) => string;
  quizScore: (pct: number) => string;
  quizPassed: string;
  quizNotPassed: (pass: number) => string;
  quizYourAnswer: string;
  quizRightAnswer: string;
  quizNoAnswer: string;
  quizTryAgain: string;
  quizAttemptsLeft: (n: number) => string;
  quizNoAttempts: string;
  quizMarks: (earned: number, total: number) => string;
}

const optionLook = (on: boolean) =>
  cn(
    'flex w-full items-start gap-3 rounded-[16px] border-2 px-4 py-3 text-left text-[15px] transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:cursor-default',
    on ? 'border-primary bg-secondary font-semibold' : 'border-border bg-card hover:border-primary/40',
  );

/** Every question, answerable. */
export function QuizQuestions({
  t,
  questions,
  answers,
  onAnswer,
  disabled = false,
}: {
  t: QuizWords;
  questions: LearnerQuestion[];
  answers: Record<string, QuizAnswer>;
  onAnswer?: ((id: string, answer: QuizAnswer) => void) | undefined;
  disabled?: boolean;
}) {
  return (
    <ol className="grid gap-5" data-part="questions">
      {questions.map((q, i) => {
        const a = answers[q.id];
        return (
          <li key={q.id} data-question={q.id} className="rounded-card border bg-card p-5 shadow-soft sm:p-6">
            <p className="flex items-center justify-between gap-3 text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">
              <span>{t.quizQuestionN(i + 1, questions.length)}</span>
              <span>{t.quizPoints(q.points)}</span>
            </p>
            <p className="mt-2 whitespace-pre-line text-pretty text-lg font-bold leading-snug">{q.prompt}</p>
            {q.kind === 'single' || q.kind === 'multiple' ? (
              <>
                <p className="mt-1 text-[13px] text-muted-foreground">{q.kind === 'multiple' ? t.quizChooseSeveral : t.quizChooseOne}</p>
                <div role={q.kind === 'single' ? 'radiogroup' : 'group'} aria-label={q.prompt} className="mt-4 grid gap-2.5">
                  {q.options.map((o) => {
                    const on = q.kind === 'single' ? a === o.id : Array.isArray(a) && a.includes(o.id);
                    return (
                      <button
                        key={o.id}
                        type="button"
                        role={q.kind === 'single' ? 'radio' : 'checkbox'}
                        aria-checked={on}
                        data-option={o.id}
                        disabled={disabled}
                        onClick={() => {
                          if (!onAnswer) return;
                          if (q.kind === 'single') onAnswer(q.id, o.id);
                          else {
                            const now = Array.isArray(a) ? a : [];
                            onAnswer(q.id, on ? now.filter((x) => x !== o.id) : [...now, o.id]);
                          }
                        }}
                        className={optionLook(on)}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'mt-0.5 flex size-5 flex-none items-center justify-center border-2',
                            q.kind === 'single' ? 'rounded-full' : 'rounded-[6px]',
                            on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card',
                          )}
                        >
                          {on ? <Check className="size-3" strokeWidth={3.5} /> : null}
                        </span>
                        <span className="min-w-0">{o.text}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : q.kind === 'true_false' ? (
              <div role="radiogroup" aria-label={q.prompt} className="mt-4 grid grid-cols-2 gap-2.5">
                {([true, false] as const).map((v) => (
                  <button
                    key={String(v)}
                    type="button"
                    role="radio"
                    aria-checked={a === v}
                    data-option={String(v)}
                    disabled={disabled}
                    onClick={() => onAnswer?.(q.id, v)}
                    className={cn(optionLook(a === v), 'justify-center font-bold')}
                  >
                    {v ? t.quizTrue : t.quizFalse}
                  </button>
                ))}
              </div>
            ) : (
              <input
                type="text"
                value={typeof a === 'string' ? a : ''}
                disabled={disabled}
                maxLength={500}
                placeholder={t.quizTypeAnswer}
                aria-label={q.prompt}
                onChange={(e) => onAnswer?.(q.id, e.target.value)}
                className="mt-4 h-12 w-full rounded-[16px] border-2 bg-card px-4 text-[15px] outline-none focus:border-primary"
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

const show = (q: LearnerQuestion, answer: QuizAnswer | null, t: QuizWords): string => {
  if (answer === null || answer === undefined || (Array.isArray(answer) && answer.length === 0) || answer === '') return t.quizNoAnswer;
  if (typeof answer === 'boolean') return answer ? t.quizTrue : t.quizFalse;
  if (Array.isArray(answer)) return answer.map((id) => q.options.find((o) => o.id === id)?.text ?? id).join(', ');
  if (q.kind === 'single') return q.options.find((o) => o.id === answer)?.text ?? answer;
  return answer;
};

/** The result of one attempt: the score, and each question with the key and the explanation. */
export function QuizResultView({
  t,
  questions,
  result,
  passMarkPct,
  onRetry,
}: {
  t: QuizWords;
  questions: LearnerQuestion[];
  result: QuizResult;
  passMarkPct: number;
  onRetry?: (() => void) | undefined;
}) {
  const canRetry = result.attemptsLeft === null || result.attemptsLeft > 0;
  return (
    <div data-part="result" data-passed={result.passed}>
      <section
        className={cn(
          'flex flex-wrap items-center gap-5 rounded-card border p-6 sm:p-7',
          result.passed ? 'border-primary/25 bg-secondary' : 'border-cta/50 bg-cta/10',
        )}
      >
        <span className={cn('flex size-16 flex-none items-center justify-center rounded-[20px]', result.passed ? 'bg-primary text-primary-foreground' : 'bg-cta text-cta-foreground')}>
          {result.passed ? <Trophy className="size-8" aria-hidden="true" /> : <RotateCcw className="size-8" aria-hidden="true" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[28px] font-extrabold leading-tight tracking-tight">{t.quizScore(result.scorePct)}</p>
          <p className="mt-1 font-semibold">{result.passed ? t.quizPassed : t.quizNotPassed(passMarkPct)}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t.quizMarks(result.earned, result.total)}
            {result.attemptsLeft !== null ? ` · ${result.attemptsLeft > 0 ? t.quizAttemptsLeft(result.attemptsLeft) : t.quizNoAttempts}` : ''}
          </p>
        </div>
        {onRetry && canRetry && !result.passed ? (
          <Button onClick={onRetry}>
            <RotateCcw aria-hidden="true" />
            {t.quizTryAgain}
          </Button>
        ) : null}
      </section>

      <ol className="mt-5 grid gap-4">
        {questions.map((q, i) => {
          const r = result.questions.find((x) => x.id === q.id);
          if (!r) return null;
          const right =
            q.kind === 'true_false'
              ? r.correctAnswer === null
                ? ''
                : r.correctAnswer
                  ? t.quizTrue
                  : t.quizFalse
              : q.kind === 'short'
                ? r.acceptedAnswers.join(' / ')
                : r.correctOptions.map((id) => q.options.find((o) => o.id === id)?.text ?? id).join(', ');
          return (
            <li key={q.id} data-reveal={q.id} data-right={r.right} className={cn('rounded-card border bg-card p-5 sm:p-6', r.right ? 'border-primary/30' : 'border-destructive/30')}>
              <p className="flex items-start gap-2.5 font-bold leading-snug">
                {r.right ? <CircleCheck className="mt-0.5 size-5 flex-none text-primary" aria-hidden="true" /> : <CircleX className="mt-0.5 size-5 flex-none text-destructive" aria-hidden="true" />}
                <span>
                  <span className="sr-only">{i + 1}. </span>
                  {q.prompt}
                </span>
              </p>
              <dl className="mt-3 grid gap-1.5 pl-7 text-[15px]">
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">{t.quizYourAnswer}</dt>
                  <dd className={cn('font-semibold', r.right ? 'text-primary' : 'text-destructive')}>
                    {r.right ? null : <X className="mr-1 inline size-4" aria-hidden="true" />}
                    {show(q, r.yourAnswer, t)}
                  </dd>
                </div>
                {!r.right ? (
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="text-muted-foreground">{t.quizRightAnswer}</dt>
                    <dd className="font-semibold text-primary">{right}</dd>
                  </div>
                ) : null}
              </dl>
              {r.explanation ? <p className="mt-3 rounded-[14px] bg-muted px-4 py-3 pl-7 text-[15px] leading-relaxed text-foreground/85">{r.explanation}</p> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
