'use client';

/**
 * Applying, in four short steps - your profile, the school's questions, a
 * note, a last look - and then the moment it is sent. The idempotency key is
 * made once per visit to the form, so a double tap or a retry after a dropped
 * connection is one application, not two.
 */
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, FileCheck2, PencilLine, TriangleAlert } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import type { Application, ApplyInput, Candidate, Job } from '../careers-api.ts';
import { completeness, photoSrc, salaryText, shortRupees } from '../careers-api.ts';
import { errorText } from '../auth/sign-in.tsx';
import { postJson } from '../auth/client.ts';
import { BOARD_LABEL, TRAINING_NAME } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Input, Textarea } from '../ui/input.tsx';
import { Appear, FadeIn, Spinner, StepSwap, SuccessBurst, useOnline } from '../ui/motion.tsx';
import { Band, Crest, PageWrap } from '../ui/parts.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { WithRead, useMe } from './shared.tsx';

const STEPS = ['profile', 'questions', 'note', 'review'] as const;
type Step = (typeof STEPS)[number] | 'done';
const STEP_LABEL: Record<(typeof STEPS)[number], string> = { profile: 'Your profile', questions: 'Questions', note: 'A note', review: 'Send' };

export function ApplyScreen({ job }: { job: Job }) {
  const me = useMe();
  return (
    <>
      <Band className="-mt-16 pt-16">
        <PageWrap className="relative pb-10 pt-8 sm:pb-12">
          <a href={`/jobs/${job.slug}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/65 transition-colors hover:text-white">
            <ArrowLeft className="size-4" aria-hidden="true" /> Back to the job
          </a>
          <div className="mt-6 flex items-center gap-4">
            <Crest school={job.school} size="md" />
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-cta">Applying for</p>
              <h1 className="display text-[28px] font-medium leading-tight text-white sm:text-[40px]">{job.title}</h1>
              <p className="text-sm text-white/70">
                {job.school.name} · {job.school.city} · {salaryText(job.salary)} a month
              </p>
            </div>
          </div>
        </PageWrap>
      </Band>
      <PageWrap className="max-w-3xl py-10 sm:py-14">
        <WithRead query={me} skeleton={<ApplySkeleton />} next={`/jobs/${job.slug}/apply`} band={false}>
          {(candidate) => <ApplyFlow job={job} candidate={candidate} />}
        </WithRead>
      </PageWrap>
    </>
  );
}

function Stepper({ step }: { step: Step }) {
  const at = step === 'done' ? STEPS.length : STEPS.indexOf(step);
  return (
    <ol className="mb-8 grid grid-cols-4 gap-2" aria-label="Steps">
      {STEPS.map((s, i) => (
        <li key={s} aria-current={i === at ? 'step' : undefined}>
          <span className={cn('block h-1.5 rounded-full', i < at ? 'bg-primary' : i === at ? 'bg-cta' : 'bg-border')} />
          <span className={cn('mt-2 block text-xs font-bold max-sm:sr-only', i <= at ? 'text-foreground' : 'text-muted-foreground')}>
            {i + 1}. {STEP_LABEL[s]}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-card border bg-card p-5 shadow-soft sm:p-8">{children}</div>;
}

function newKey(): string {
  const c = globalThis.crypto as Crypto | undefined;
  return c?.randomUUID ? c.randomUUID() : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function ApplyFlow({ job, candidate }: { job: Job; candidate: Candidate }) {
  const client = useQueryClient();
  const online = useOnline();
  const key = useMemo(newKey, []);
  const [step, setStep] = useState<Step>('profile');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [expected, setExpected] = useState(candidate.expectedMonthly === null ? '' : String(candidate.expectedMonthly));
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<{ text: string; conflict?: boolean; profile?: boolean } | null>(null);
  const [sent, setSent] = useState<Application | null>(null);
  const noteId = useId();
  const payId = useId();
  const score = completeness(candidate).score;
  const missing = job.questions.filter((q) => q.required && !answers[q.id]?.trim());
  const noticeFromAnswer = (): number => {
    const a = answers['notice'];
    return a === 'Immediately' ? 0 : a === 'Within 30 days' ? 30 : a === 'Within 60 days' ? 60 : a === 'Next academic year' ? 150 : candidate.noticeDays;
  };

  const send = async () => {
    setSending(true);
    setProblem(null);
    const body: ApplyInput = {
      coverNote: note,
      expectedMonthly: expected ? Number.parseInt(expected.replace(/[^0-9]/g, ''), 10) : null,
      noticeDays: noticeFromAnswer(),
      answers,
      idempotencyKey: key,
    };
    const outcome = await postJson<Application>(`/api/careers/jobs/${job.slug}/apply`, body);
    setSending(false);
    if (!outcome.ok) {
      setProblem(
        outcome.error === 'conflict'
          ? { text: 'You have already applied for this job. Its progress is on your applications page.', conflict: true }
          : outcome.error === 'profileIncomplete'
            ? { text: 'Schools need to know who is applying. Add your name and a few details to your profile, then apply again.', profile: true }
            : outcome.error === 'expired'
              ? { text: 'Your session ended. Sign in again – your answers are kept on this page.' }
              : outcome.error === 'fields'
                ? { text: 'One of the answers needs another look. Go back and check the questions.' }
                : { text: errorText(outcome.error) },
      );
      return;
    }
    setSent(outcome.data);
    void client.invalidateQueries({ queryKey: ['applications'] });
    setStep('done');
  };

  if (step === 'done' && sent) return <Sent job={job} />;

  return (
    <div>
      <Stepper step={step} />
      <StepSwap step={step}>
        {step === 'profile' ? (
          <Card>
            <h2 className="display text-[28px] font-semibold leading-tight">This is what {job.school.name} will see</h2>
            <p className="mt-2 text-[15px] text-muted-foreground">Your profile goes with the application. Change anything first, if you like.</p>
            <div className="mt-6 rounded-[20px] border bg-muted/60 p-5">
              <div className="flex items-center gap-4">
                {candidate.photo ? (
                  <img src={photoSrc(candidate.photo)} alt="Your photo" className="size-14 flex-none rounded-full object-cover" data-part="apply-photo" />
                ) : null}
                <div className="min-w-0">
                  <p className="text-lg font-bold">{candidate.fullName || 'No name yet'}</p>
                  <p className="text-sm text-muted-foreground">
                    {candidate.headline} · {candidate.city}
                  </p>
                </div>
              </div>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Subjects</dt>
                  <dd className="font-semibold">{candidate.subjects.join(', ') || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Boards</dt>
                  <dd className="font-semibold">{candidate.boards.map((b) => BOARD_LABEL[b]).join(', ') || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Experience</dt>
                  <dd className="font-semibold">{candidate.experienceYears} years</dd>
                </div>
                {candidate.currentSchool ? (
                  <div>
                    <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Working at</dt>
                    <dd className="font-semibold">
                      {candidate.currentTitle ? `${candidate.currentTitle}, ` : ''}
                      {candidate.currentSchool}
                    </dd>
                  </div>
                ) : null}
                {candidate.trainingKinds.length > 0 ? (
                  <div>
                    <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Training and tests</dt>
                    <dd className="font-semibold">{candidate.trainingKinds.map((k) => TRAINING_NAME[k]).join(', ')}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Profile</dt>
                  <dd className="font-semibold">{score}% complete</dd>
                </div>
              </dl>
              {candidate.resume ? (
                <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-primary">
                  <FileCheck2 className="size-4" aria-hidden="true" /> {candidate.resume.fileName}
                </p>
              ) : (
                <p className="mt-4 flex items-center gap-2 rounded-control bg-highlight px-3 py-2 text-sm font-semibold text-highlight-foreground">
                  <TriangleAlert className="size-4" aria-hidden="true" /> No resume yet. Schools shortlist far more often with one.
                </p>
              )}
            </div>
            {!candidate.fullName ? (
              <p role="alert" className="mt-5 flex items-center gap-2 rounded-control bg-highlight px-3 py-2 text-sm font-semibold text-highlight-foreground">
                <TriangleAlert className="size-4 flex-none" aria-hidden="true" /> Add your name to your profile before you apply. Schools need to know who is applying.
              </p>
            ) : null}
            <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
              <Button asChild variant="ghost">
                <a href="/me">
                  <PencilLine aria-hidden="true" /> Edit profile
                </a>
              </Button>
              <Button type="button" variant="cta" size="lg" onClick={() => setStep('questions')} disabled={!candidate.fullName}>
                Looks right <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          </Card>
        ) : step === 'questions' ? (
          <Card>
            <h2 className="display text-[28px] font-semibold leading-tight">{job.school.name} asks</h2>
            <div className="mt-6 space-y-6">
              {job.questions.map((q) => (
                <div key={q.id}>
                  <p id={`q-${q.id}`} className="mb-2 text-[15px] font-semibold">
                    {q.label}
                    {q.required ? <span className="text-destructive"> *</span> : null}
                  </p>
                  {q.kind === 'choice' ? (
                    <div role="radiogroup" aria-labelledby={`q-${q.id}`} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(q.options ?? []).map((o) => {
                        const on = answers[q.id] === o;
                        return (
                          <button
                            key={o}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => setAnswers((a) => ({ ...a, [q.id]: o }))}
                            className={cn('rounded-[16px] border px-4 py-3 text-left text-sm font-semibold transition-colors', on ? 'border-primary bg-accent text-accent-foreground ring-2 ring-primary/20' : 'bg-card hover:border-primary/40')}
                          >
                            {o}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <Textarea aria-labelledby={`q-${q.id}`} rows={3} maxLength={1000} value={answers[q.id] ?? ''} onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))} />
                  )}
                </div>
              ))}
              <div>
                <label htmlFor={payId} className="mb-2 block text-[15px] font-semibold">
                  Expected monthly salary (₹)
                </label>
                <Input id={payId} inputMode="numeric" value={expected} onChange={(e) => setExpected(e.target.value)} className="max-w-xs" />
                <p className="mt-1.5 text-xs text-muted-foreground">This job pays {salaryText(job.salary)}. {expected ? `You asked for ${shortRupees(Number.parseInt(expected.replace(/[^0-9]/g, '') || '0', 10))}.` : 'Leave blank to discuss.'}</p>
              </div>
            </div>
            <Nav back={() => setStep('profile')} next={() => setStep('note')} disabled={missing.length > 0} hint={missing.length > 0 ? 'Answer the starred questions to go on.' : undefined} />
          </Card>
        ) : step === 'note' ? (
          <Card>
            <h2 className="display text-[28px] font-semibold leading-tight">Anything you want them to know?</h2>
            <p className="mt-2 text-[15px] text-muted-foreground">Optional, and short is best: why this school, why now.</p>
            <label htmlFor={noteId} className="sr-only">
              A note to the school
            </label>
            <Textarea id={noteId} rows={6} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className="mt-5" placeholder={`I would love to teach at ${job.school.name} because…`} />
            <p className="mt-1.5 text-right text-xs tabular-nums text-muted-foreground">{note.length} / 2000</p>
            <Nav back={() => setStep('questions')} next={() => setStep('review')} />
          </Card>
        ) : (
          <Card>
            <h2 className="display text-[28px] font-semibold leading-tight">Ready to send</h2>
            <dl className="mt-6 divide-y rounded-[20px] border">
              {[
                ['To', `${job.school.name}, ${job.school.city}`],
                ['For', job.title],
                ['With', `Your profile${candidate.photo ? ', photo' : ''}${candidate.resume ? ` and ${candidate.resume.fileName}` : ' (no resume)'}`],
                ...job.questions.map((q) => [q.label, answers[q.id] || '—']),
                ['Expected salary', expected ? `${shortRupees(Number.parseInt(expected.replace(/[^0-9]/g, '') || '0', 10))} a month` : 'To discuss'],
                ['Note', note || 'No note'],
              ].map(([k, v]) => (
                <div key={k} className="grid grid-cols-1 gap-1 p-4 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-4">
                  <dt className="text-sm text-muted-foreground">{k}</dt>
                  <dd className="whitespace-pre-line break-words text-sm font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            <Appear show={problem !== null}>
              <div role="alert" className="mt-5 rounded-control bg-highlight px-4 py-3 text-sm font-medium text-highlight-foreground">
                {problem?.text}{' '}
                {problem?.profile ? (
                  <a href="/me" className="font-bold underline">
                    Finish your profile
                  </a>
                ) : null}
                {problem?.conflict ? (
                  <a href="/me/applications" className="font-bold underline">
                    See your applications
                  </a>
                ) : null}
              </div>
            </Appear>
            {!online ? <p className="mt-5 rounded-control bg-highlight px-4 py-3 text-sm font-semibold text-highlight-foreground">You are offline. Your answers are safe here; send when you are back.</p> : null}
            <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
              <Button type="button" variant="ghost" onClick={() => setStep('note')} disabled={sending}>
                <ArrowLeft aria-hidden="true" /> Back
              </Button>
              <Button type="button" variant="cta" size="lg" className="shadow-glow" onClick={() => void send()} disabled={sending || !online}>
                {sending ? <Spinner className="size-5" /> : null}
                Send application
              </Button>
            </div>
          </Card>
        )}
      </StepSwap>
    </div>
  );
}

function Nav({ back, next, disabled = false, hint }: { back: () => void; next: () => void; disabled?: boolean; hint?: string | undefined }) {
  return (
    <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
      <Button type="button" variant="ghost" onClick={back}>
        <ArrowLeft aria-hidden="true" /> Back
      </Button>
      <span className="flex items-center gap-3">
        {hint ? <span className="text-xs text-muted-foreground max-sm:hidden">{hint}</span> : null}
        <Button type="button" variant="cta" size="lg" onClick={next} disabled={disabled}>
          Continue <ArrowRight aria-hidden="true" />
        </Button>
      </span>
    </div>
  );
}

/** The moment it is sent. */
function Sent({ job }: { job: Job }) {
  return (
    <FadeIn className="rounded-[32px] border bg-card px-6 py-12 text-center shadow-card sm:px-12 sm:py-16" >
      <div role="status">
        <SuccessBurst />
        <h2 className="display mt-6 text-[36px] font-semibold leading-tight sm:text-[48px]">
          Sent to <em className="text-primary">{job.school.name}.</em>
        </h2>
        <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-muted-foreground">
          Your profile and resume are with the school now. You will see every step they take – viewed, shortlisted, interview – on your timeline, the moment it happens.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild variant="cta" size="lg">
            <a href="/me/applications">
              Track this application <ArrowRight aria-hidden="true" />
            </a>
          </Button>
          <Button asChild variant="outline" size="lg">
            <a href="/jobs">Keep browsing</a>
          </Button>
        </div>
      </div>
    </FadeIn>
  );
}

export function ApplySkeleton() {
  return (
    <div>
      <div className="mb-8 grid grid-cols-4 gap-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-1.5 rounded-full" />
        ))}
      </div>
      <div className="space-y-4 rounded-card border bg-card p-8 shadow-soft">
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-40 rounded-[20px]" />
        <div className="flex justify-end">
          <Skeleton className="h-12 w-40 rounded-full" />
        </div>
      </div>
    </div>
  );
}
