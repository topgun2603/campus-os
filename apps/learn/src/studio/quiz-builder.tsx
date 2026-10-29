'use client';

/**
 * Building a quiz (S4-PUB-15): the settings - pass mark, attempts, shuffling
 * - and the questions, each of four types, with the right answers marked,
 * an explanation, points, and how it has gone so far. A question at fault
 * says so on its own card before anything is sent; "Preview as a learner"
 * shows the quiz exactly as the player draws it, without the key.
 */
import { ArrowDown, ArrowLeft, ArrowUp, Check, Eye, ListChecks, PencilLine, Plus, Save, Trash2, TriangleAlert, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { postJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import type { DraftQuestion, DraftQuiz, QuestionKind, QuestionStat, QuizAnswer } from '../learning/quiz-model.ts';
import { blankQuestion, QUESTION_KINDS, questionProblem, retype } from '../learning/quiz-model.ts';
import { QuizQuestions } from '../learning/quiz-view.tsx';
import { learnStrings } from '../learning/strings.ts';
import { Button } from '../ui/button.tsx';
import { Alert } from '../ui/form.tsx';
import { Spinner, useOnline } from '../ui/motion.tsx';
import { Checkbox } from '../ui/checkbox.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { Slider } from '../ui/slider.tsx';
import { getJson } from './client.ts';
import type { QuizStrings } from './quiz-strings.ts';
import { quizStrings } from './quiz-strings.ts';
import { studioStrings } from './strings.ts';
import type { StudioStateKind } from './views.tsx';
import { StudioState } from './views.tsx';

interface Loaded {
  title: string;
  quiz: DraftQuiz;
  stats: { attempts: number; passed: number; questions: QuestionStat[] };
}

type Load = { kind: 'loading' } | { kind: 'ok'; data: Loaded } | { kind: 'state'; state: StudioStateKind | 'notFound' };

export function QuizBuilderApp({ courseId, lessonId }: { courseId: string; lessonId: string }) {
  const t = quizStrings();
  const studio = studioStrings('en');
  const online = useOnline();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const fetchQuiz = useCallback(async () => {
    setLoad({ kind: 'loading' });
    const r = await getJson<Loaded>(`/api/studio/lessons/${lessonId}/quiz`);
    if (r.ok) return setLoad({ kind: 'ok', data: r.data });
    if (r.error === 'expired') {
      window.location.assign(`/sign-in?as=teacher&reason=expired&next=${encodeURIComponent(location.pathname)}`);
      return;
    }
    setLoad({
      kind: 'state',
      state: r.error === 'forbidden' ? 'learner' : r.error === 'offline' ? 'offline' : r.error === 'missing' ? 'notFound' : r.error === 'busy' ? 'busy' : 'error',
    });
  }, [lessonId]);

  useEffect(() => {
    void fetchQuiz();
  }, [fetchQuiz]);

  if (load.kind === 'loading') {
    return (
      <div aria-busy="true" data-state="loading">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="mt-6 h-9" width="44%" />
        <Skeleton className="mt-6 h-[120px] w-full rounded-card" />
        <Skeleton className="mt-5 h-[260px] w-full rounded-card" />
      </div>
    );
  }
  if (load.kind === 'state') {
    if (load.state === 'notFound') {
      return (
        <div data-state="notFound" className="rounded-card border border-dashed bg-muted/60 px-6 py-12 text-center">
          <p className="text-lg font-extrabold">{t.notQuiz}</p>
          <Button asChild variant="outline" className="mt-6">
            <a href={`/studio/courses/${courseId}`}>{t.back}</a>
          </Button>
        </div>
      );
    }
    return <StudioState s={studio} kind={!online ? 'offline' : load.state} onRetry={() => void fetchQuiz()} />;
  }
  return <Builder t={t} courseId={courseId} lessonId={lessonId} initial={load.data} online={online} />;
}

type Status = { kind: 'clean'; saved: boolean } | { kind: 'dirty' } | { kind: 'saving' } | { kind: 'failed'; offline: boolean; message: string | null };

function Builder({ t, courseId, lessonId, initial, online }: { t: QuizStrings; courseId: string; lessonId: string; initial: Loaded; online: boolean }) {
  const [quiz, setQuiz] = useState<DraftQuiz>(() =>
    initial.quiz.questions.length ? initial.quiz : { ...initial.quiz, questions: [blankQuestion('single')] },
  );
  const [status, setStatus] = useState<Status>({ kind: 'clean', saved: false });
  const [tried, setTried] = useState(false);
  const [preview, setPreview] = useState(false);
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, QuizAnswer>>({});
  const learner = learnStrings('en');

  const problems = useMemo(() => quiz.questions.map(questionProblem), [quiz.questions]);
  const faults = problems.filter(Boolean).length;
  const dirty = status.kind === 'dirty' || status.kind === 'failed';

  const change = (next: DraftQuiz) => {
    setQuiz(next);
    if (status.kind !== 'saving') setStatus({ kind: 'dirty' });
  };
  const setQuestion = (i: number, q: DraftQuestion) => change({ ...quiz, questions: quiz.questions.map((x, n) => (n === i ? q : x)) });
  const move = (i: number, by: number) => {
    const qs = [...quiz.questions];
    const j = i + by;
    if (j < 0 || j >= qs.length) return;
    [qs[i], qs[j]] = [qs[j] as DraftQuestion, qs[i] as DraftQuestion];
    change({ ...quiz, questions: qs });
  };

  const save = async () => {
    setTried(true);
    if (faults > 0 || status.kind === 'saving') return;
    setStatus({ kind: 'saving' });
    const r = await postJson<{ quiz: DraftQuiz }>(`/api/studio/lessons/${lessonId}/quiz`, quiz);
    if (!r.ok) {
      if (r.error === 'expired') {
        window.location.assign(`/sign-in?as=teacher&reason=expired&next=${encodeURIComponent(location.pathname)}`);
        return;
      }
      const message = typeof r.detail?.['message'] === 'string' ? r.detail['message'] : null;
      setStatus({ kind: 'failed', offline: r.error === 'offline', message });
      return;
    }
    setQuiz(r.data.quiz);
    setStatus({ kind: 'clean', saved: true });
  };

  // Ctrl/Cmd + S saves.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [dirty]);

  const learnerQuestions = quiz.questions.map((q) => ({
    id: q.id,
    kind: q.kind,
    prompt: q.prompt || '…',
    options: q.options.map((text, n) => ({ id: 'abcdefghij'[n] ?? String(n), text: text || '…' })),
    points: q.points,
  }));

  return (
    <div data-view="quiz-builder">
      <a href={`/studio/courses/${courseId}`} className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t.back}
      </a>
      <header className="mb-6 mt-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-primary">
            <ListChecks className="size-3.5" aria-hidden="true" />
            {t.kicker}
          </p>
          <h1 className="mt-1 text-balance text-[26px] font-extrabold leading-tight tracking-tight sm:text-[32px]">{initial.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t.results(initial.stats.attempts, initial.stats.passed)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {status.kind === 'saving' ? (
            <span className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
              <Spinner className="[&_svg]:size-4" />
              {t.saving}
            </span>
          ) : dirty ? (
            <span className="text-sm font-semibold text-foreground/70">{t.unsaved}</span>
          ) : status.kind === 'clean' && status.saved ? (
            <span className="flex items-center gap-1.5 text-sm font-semibold text-primary" data-save="clean">
              <Check className="size-4" aria-hidden="true" />
              {t.saved}
            </span>
          ) : null}
          <Button variant="outline" onClick={() => setPreview((p) => !p)}>
            {preview ? <PencilLine aria-hidden="true" /> : <Eye aria-hidden="true" />}
            {preview ? t.closePreview : t.preview}
          </Button>
          <Button onClick={() => void save()} disabled={status.kind === 'saving' || (!dirty && status.kind === 'clean')}>
            <Save aria-hidden="true" />
            {t.save}
          </Button>
        </div>
      </header>

      {status.kind === 'failed' ? (
        <div className="mb-4" data-state={status.offline || !online ? 'offline' : 'error'}>
          <Alert tone={status.offline || !online ? 'offline' : 'error'}>{status.message ?? (status.offline || !online ? t.saveOffline : t.saveFailed)}</Alert>
        </div>
      ) : null}
      {tried && faults > 0 ? (
        <div className="mb-4">
          <Alert tone="error">{t.fix(faults)}</Alert>
        </div>
      ) : null}

      {preview ? (
        <div className="rounded-card bg-muted/40 p-4 sm:p-6" data-part="preview">
          <QuizQuestions t={learner} questions={learnerQuestions} answers={previewAnswers} onAnswer={(id, a) => setPreviewAnswers((m) => ({ ...m, [id]: a }))} />
        </div>
      ) : (
        <div className="grid gap-5">
          <section aria-labelledby="quiz-settings-h" className="rounded-card border bg-card p-5 shadow-soft sm:p-6">
            <h2 id="quiz-settings-h" className="text-lg font-extrabold tracking-tight">
              {t.settings}
            </h2>
            <div className="mt-4 grid gap-5 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <span className="text-sm font-bold">{t.passMark}</span>
                <span className="flex h-11 items-center gap-3">
                  <Slider
                    min={0}
                    max={100}
                    step={5}
                    value={[quiz.passMarkPct]}
                    onValueChange={([v]) => change({ ...quiz, passMarkPct: v ?? quiz.passMarkPct })}
                    aria-label={t.passMark}
                    data-field="pass-mark"
                  />
                  <span className="w-14 text-right text-lg font-extrabold tabular-nums">{quiz.passMarkPct}%</span>
                </span>
                <span className="text-[13px] text-muted-foreground">{t.passMarkHint}</span>
              </div>
              <div className="grid content-start gap-1.5">
                <span className="text-sm font-bold" id="quiz-attempts">
                  {t.attempts}
                </span>
                <Select value={String(quiz.maxAttempts ?? 0)} onValueChange={(v) => change({ ...quiz, maxAttempts: Number(v) || null })}>
                  <SelectTrigger aria-labelledby="quiz-attempts" className="h-11 w-full text-[15px]" data-field="attempts">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">{t.attemptsAny}</SelectItem>
                    {[1, 2, 3, 5, 10].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {t.attemptsN(n)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-center gap-3 sm:col-span-2">
                <Checkbox checked={quiz.shuffle} onCheckedChange={(c) => change({ ...quiz, shuffle: c === true })} />
                <span className="text-[15px] font-semibold">{t.shuffle}</span>
              </label>
            </div>
          </section>

          <h2 className="mt-2 text-lg font-extrabold tracking-tight">{t.questions}</h2>
          <ol className="grid gap-4">
            {quiz.questions.map((q, i) => (
              <QuestionCard
                key={q.id}
                t={t}
                q={q}
                n={i}
                count={quiz.questions.length}
                problem={tried || q.prompt ? problems[i] ?? null : null}
                stat={initial.stats.questions.find((x) => x.id === q.id) ?? null}
                onChange={(next) => setQuestion(i, next)}
                onMove={(by) => move(i, by)}
                onRemove={() => change({ ...quiz, questions: quiz.questions.filter((_, n) => n !== i) })}
              />
            ))}
          </ol>
          {quiz.questions.length === 0 ? <p className="rounded-card border border-dashed bg-muted/40 px-6 py-8 text-center text-muted-foreground">{t.empty}</p> : null}
          <div className="flex flex-wrap gap-2">
            {QUESTION_KINDS.map((k) => (
              <Button key={k} variant="outline" onClick={() => change({ ...quiz, questions: [...quiz.questions, blankQuestion(k)] })} data-add={k}>
                <Plus aria-hidden="true" />
                {t.kind[k]}
              </Button>
            ))}
          </div>
          <p className="text-[13px] text-muted-foreground">{t.backToReview}</p>
        </div>
      )}
    </div>
  );
}

function QuestionCard({
  t,
  q,
  n,
  count,
  problem,
  stat,
  onChange,
  onMove,
  onRemove,
}: {
  t: QuizStrings;
  q: DraftQuestion;
  n: number;
  count: number;
  problem: string | null;
  stat: QuestionStat | null;
  onChange: (q: DraftQuestion) => void;
  onMove: (by: number) => void;
  onRemove: () => void;
}) {
  const choice = q.kind === 'single' || q.kind === 'multiple';
  const toggle = (i: number) => {
    if (q.kind === 'single') return onChange({ ...q, correctOptions: [i] });
    const on = q.correctOptions.includes(i);
    onChange({ ...q, correctOptions: on ? q.correctOptions.filter((x) => x !== i) : [...q.correctOptions, i].sort((a, b) => a - b) });
  };
  const removeOption = (i: number) =>
    onChange({
      ...q,
      options: q.options.filter((_, x) => x !== i),
      correctOptions: q.correctOptions.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)),
    });
  return (
    <li data-question={q.id} data-problem={problem ?? undefined} className={cn('rounded-card border bg-card p-5 shadow-soft sm:p-6', problem && 'border-destructive/40')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">{t.questionN(n + 1)}</p>
        <div className="flex items-center gap-1">
          {stat && stat.attempts > 0 ? (
            <span className="mr-2 rounded-full bg-secondary px-2.5 py-1 text-[12px] font-bold text-secondary-foreground" data-part="rate">
              {t.rightRate(Math.round((stat.right / stat.attempts) * 100), stat.attempts)}
            </span>
          ) : null}
          <IconButton label={t.moveUp} disabled={n === 0} onClick={() => onMove(-1)} Icon={ArrowUp} />
          <IconButton label={t.moveDown} disabled={n === count - 1} onClick={() => onMove(1)} Icon={ArrowDown} />
          <IconButton label={t.remove} onClick={onRemove} Icon={Trash2} danger />
        </div>
      </div>

      <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px_110px]">
        <label className="grid gap-1.5 sm:col-span-1">
          <span className="text-sm font-bold">{t.prompt}</span>
          <textarea
            value={q.prompt}
            onChange={(e) => onChange({ ...q, prompt: e.target.value })}
            placeholder={t.promptPlaceholder}
            rows={2}
            maxLength={2000}
            className="min-h-[72px] resize-y rounded-[14px] border bg-card px-3.5 py-2.5 text-[15px] outline-none focus:border-primary"
          />
        </label>
        <div className="grid content-start gap-1.5">
          <span className="text-sm font-bold" id={`${q.id}-type`}>
            {t.type}
          </span>
          <Select value={q.kind} onValueChange={(v) => onChange(retype(q, v as QuestionKind))}>
            <SelectTrigger aria-labelledby={`${q.id}-type`} className="h-11 w-full text-[15px]" data-field="type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {QUESTION_KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {t.kind[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid content-start gap-1.5">
          <span className="text-sm font-bold" id={`${q.id}-points`}>
            {t.points}
          </span>
          <Select value={String(q.points)} onValueChange={(v) => onChange({ ...q, points: Number(v) })}>
            <SelectTrigger aria-labelledby={`${q.id}-points`} className="h-11 w-full text-[15px]" data-field="points">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="min-w-[6rem]">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((p) => (
                <SelectItem key={p} value={String(p)}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {choice ? (
        <fieldset className="mt-4">
          <legend className="text-sm font-bold">{q.kind === 'single' ? t.optionsOne : t.options}</legend>
          <div className="mt-2 grid gap-2">
            {q.options.map((o, i) => {
              const on = q.correctOptions.includes(i);
              return (
                <div key={i} className={cn('flex items-center gap-2 rounded-[14px] border-2 p-1.5 pl-2', on ? 'border-primary bg-secondary/60' : 'border-border')}>
                  <button
                    type="button"
                    role={q.kind === 'single' ? 'radio' : 'checkbox'}
                    aria-checked={on}
                    aria-label={`${t.right}: ${t.optionN(i + 1)}`}
                    data-mark={i}
                    onClick={() => toggle(i)}
                    className={cn(
                      'flex size-7 flex-none items-center justify-center border-2',
                      q.kind === 'single' ? 'rounded-full' : 'rounded-[8px]',
                      on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-primary/50',
                    )}
                  >
                    {on ? <Check className="size-4" strokeWidth={3} aria-hidden="true" /> : null}
                  </button>
                  <input
                    value={o}
                    maxLength={500}
                    onChange={(e) => onChange({ ...q, options: q.options.map((x, n2) => (n2 === i ? e.target.value : x)) })}
                    placeholder={t.optionN(i + 1)}
                    aria-label={t.optionN(i + 1)}
                    className="h-10 min-w-0 flex-1 bg-transparent px-1 text-[15px] outline-none"
                  />
                  {q.options.length > 2 ? <IconButton label={t.removeOption} onClick={() => removeOption(i)} Icon={X} /> : null}
                </div>
              );
            })}
          </div>
          {q.options.length < 10 ? (
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => onChange({ ...q, options: [...q.options, ''] })}>
              <Plus aria-hidden="true" />
              {t.addOption}
            </Button>
          ) : null}
        </fieldset>
      ) : q.kind === 'true_false' ? (
        <fieldset className="mt-4">
          <legend className="text-sm font-bold">{t.right}</legend>
          <div className="mt-2 grid max-w-sm grid-cols-2 gap-2">
            {([true, false] as const).map((v) => (
              <button
                key={String(v)}
                type="button"
                role="radio"
                aria-checked={q.correctAnswer === v}
                onClick={() => onChange({ ...q, correctAnswer: v })}
                className={cn('h-11 rounded-[14px] border-2 font-bold', q.correctAnswer === v ? 'border-primary bg-secondary' : 'border-border bg-card')}
              >
                {v ? t.isTrue : t.isFalse}
              </button>
            ))}
          </div>
        </fieldset>
      ) : (
        <fieldset className="mt-4">
          <legend className="text-sm font-bold">{t.accepted}</legend>
          <p className="text-[13px] text-muted-foreground">{t.acceptedHint}</p>
          <div className="mt-2 grid gap-2">
            {q.acceptedAnswers.map((a, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  value={a}
                  maxLength={200}
                  onChange={(e) => onChange({ ...q, acceptedAnswers: q.acceptedAnswers.map((x, n2) => (n2 === i ? e.target.value : x)) })}
                  aria-label={t.acceptedN(i + 1)}
                  placeholder={t.acceptedN(i + 1)}
                  className="h-11 min-w-0 flex-1 rounded-[14px] border bg-card px-3.5 text-[15px] outline-none focus:border-primary"
                />
                {q.acceptedAnswers.length > 1 ? <IconButton label={t.removeOption} onClick={() => onChange({ ...q, acceptedAnswers: q.acceptedAnswers.filter((_, n2) => n2 !== i) })} Icon={X} /> : null}
              </div>
            ))}
          </div>
          {q.acceptedAnswers.length < 20 ? (
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => onChange({ ...q, acceptedAnswers: [...q.acceptedAnswers, ''] })}>
              <Plus aria-hidden="true" />
              {t.addAccepted}
            </Button>
          ) : null}
        </fieldset>
      )}

      <label className="mt-4 grid gap-1.5">
        <span className="text-sm font-bold">{t.explanation}</span>
        <textarea
          value={q.explanation}
          onChange={(e) => onChange({ ...q, explanation: e.target.value })}
          placeholder={t.explanationPlaceholder}
          rows={2}
          maxLength={2000}
          className="resize-y rounded-[14px] border bg-card px-3.5 py-2.5 text-[15px] outline-none focus:border-primary"
        />
      </label>

      {problem ? (
        <p role="alert" className="mt-3 flex items-center gap-2 text-sm font-semibold text-destructive">
          <TriangleAlert className="size-4" aria-hidden="true" />
          {t.problem[problem]}
        </p>
      ) : null}
    </li>
  );
}

function IconButton({ label, onClick, Icon, disabled, danger }: { label: string; onClick: () => void; Icon: typeof X; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-9 flex-none items-center justify-center rounded-[10px] text-foreground/60 transition-colors hover:bg-accent hover:text-foreground disabled:opacity-30',
        danger && 'hover:bg-destructive/10 hover:text-destructive',
      )}
    >
      <Icon className="size-[18px]" aria-hidden="true" />
    </button>
  );
}
