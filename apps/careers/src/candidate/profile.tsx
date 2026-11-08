'use client';

/**
 * The candidate's profile: who they are, what they teach, what they expect,
 * and the photo and resume every application carries. A ring shows how complete it is,
 * because a complete profile is what a school opens first.
 */
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Camera, CircleCheck, FileCheck2, FileText, MapPin, Trash2, Upload } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import type { Board, Candidate, ProfileInput } from '../careers-api.ts';
import { BOARDS, completeness, photoSrc, shortRupees } from '../careers-api.ts';
import { errorText } from '../auth/sign-in.tsx';
import { postForm, postJson } from '../auth/client.ts';
import { BOARD_LABEL } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Input, Textarea } from '../ui/input.tsx';
import { Appear, FadeIn, ProgressRing, Spinner } from '../ui/motion.tsx';
import { Band, PageWrap } from '../ui/parts.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { WithRead, nameInitials, shortDate, useMe } from './shared.tsx';

export function ProfileScreen() {
  const me = useMe();
  return (
    <WithRead query={me} skeleton={<ProfileSkeleton />} next="/me">
      {(candidate) => <Profile candidate={candidate} />}
    </WithRead>
  );
}

function Field({ label, hint, children, id }: { label: string; hint?: string; children: ReactNode; id: string }) {
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-semibold">
        {label}
      </label>
      {children}
      {hint ? <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Section({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-6 border-b py-8 first:pt-0 last:border-b-0 last:pb-0 md:grid-cols-[220px_minmax(0,1fr)]">
      <div>
        <h2 className="font-bold">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
      </div>
      <div className="grid grid-cols-1 gap-5">{children}</div>
    </section>
  );
}

const list = (s: string): string[] =>
  s
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);

function Profile({ candidate }: { candidate: Candidate }) {
  const client = useQueryClient();
  const [form, setForm] = useState({
    fullName: candidate.fullName,
    headline: candidate.headline,
    city: candidate.city,
    experienceYears: String(candidate.experienceYears),
    subjects: candidate.subjects.join(', '),
    boards: candidate.boards,
    qualifications: candidate.qualifications.join('\n'),
    about: candidate.about,
    expectedMonthly: candidate.expectedMonthly === null ? '' : String(candidate.expectedMonthly),
    noticeDays: String(candidate.noticeDays),
  });
  const [state, setState] = useState<{ kind: 'idle' | 'saving' | 'saved' } | { kind: 'error'; text: string; field?: string }>({ kind: 'idle' });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    if (state.kind !== 'saving') setState({ kind: 'idle' });
  };
  const ids = { name: useId(), headline: useId(), city: useId(), years: useId(), subjects: useId(), quals: useId(), about: useId(), pay: useId(), notice: useId() };
  const score = completeness(candidate);

  const save = async () => {
    setState({ kind: 'saving' });
    const body: ProfileInput = {
      fullName: form.fullName,
      headline: form.headline,
      city: form.city,
      experienceYears: Number.parseInt(form.experienceYears || '0', 10),
      subjects: list(form.subjects),
      boards: form.boards,
      qualifications: list(form.qualifications),
      about: form.about,
      expectedMonthly: form.expectedMonthly ? Number.parseInt(form.expectedMonthly.replace(/[^0-9]/g, ''), 10) : null,
      noticeDays: Number.parseInt(form.noticeDays || '0', 10),
    };
    const outcome = await postJson<Candidate>('/api/careers/me/profile', body);
    if (!outcome.ok) {
      setState({ kind: 'error', text: outcome.error === 'fields' ? 'Check the highlighted field and try again.' : errorText(outcome.error), ...(outcome.field ? { field: outcome.field } : {}) });
      return;
    }
    client.setQueryData(['me'], { ok: true, data: outcome.data });
    setState({ kind: 'saved' });
  };
  const bad = (f: string) => (state.kind === 'error' && state.field === f) || undefined;

  return (
    <>
      <Band className="-mt-16 pt-16">
        <PageWrap className="relative flex flex-col gap-8 pb-12 pt-10 sm:flex-row sm:items-end sm:justify-between sm:pb-14">
          <FadeIn className="flex items-end gap-5">
            <span className="display grid size-20 flex-none place-items-center overflow-hidden rounded-[26px] bg-cta text-3xl font-semibold text-cta-foreground shadow-glow sm:size-24 sm:text-4xl">
              {candidate.photo ? (
                <img src={photoSrc(candidate.photo)} alt="" className="size-full object-cover" data-part="hero-photo" />
              ) : (
                nameInitials(candidate.fullName)
              )}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/60">Your profile</p>
              <h1 className="display mt-1 text-[34px] font-medium leading-tight text-white sm:text-[48px]">{candidate.fullName}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[15px] text-white/75">
                <span>{candidate.headline || 'Add a headline schools will see first'}</span>
                {candidate.city ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-4" aria-hidden="true" /> {candidate.city}
                  </span>
                ) : null}
              </p>
            </div>
          </FadeIn>
          <div className="flex items-center gap-4 rounded-[24px] border border-white/12 bg-white/[0.06] p-4 pr-6 text-white backdrop-blur">
            <span className="relative grid place-items-center">
              <ProgressRing value={score} size={76} stroke={7} label={`Profile ${score}% complete`} />
              <span className="display absolute text-lg font-semibold">{score}%</span>
            </span>
            <span>
              <span className="block font-bold">{score === 100 ? 'Profile complete' : 'Almost there'}</span>
              <span className="block max-w-[14rem] text-sm text-white/65">{score === 100 ? 'Schools see everything they need.' : 'Complete profiles are opened first.'}</span>
            </span>
          </div>
        </PageWrap>
      </Band>

      <PageWrap className="grid-cols-[minmax(0,1fr)] grid gap-8 py-10 sm:py-14 lg:grid-cols-[minmax(0,1fr)_360px]">
        <form
          className="rounded-card border bg-card p-5 shadow-soft sm:p-8"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          noValidate
        >
          <Section title="About you" body="Your name as it is on your certificates, and the one line a school reads first.">
            <Field label="Full name" id={ids.name}>
              <Input id={ids.name} value={form.fullName} onChange={set('fullName')} autoComplete="name" aria-invalid={bad('fullName')} />
            </Field>
            <Field label="Headline" id={ids.headline} hint="For example: PGT Physics · 7 years with CBSE board classes">
              <Input id={ids.headline} value={form.headline} onChange={set('headline')} maxLength={140} aria-invalid={bad('headline')} />
            </Field>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field label="City" id={ids.city}>
                <Input id={ids.city} value={form.city} onChange={set('city')} autoComplete="address-level2" aria-invalid={bad('city')} />
              </Field>
              <Field label="Years of experience" id={ids.years}>
                <Input id={ids.years} inputMode="numeric" value={form.experienceYears} onChange={set('experienceYears')} aria-invalid={bad('experienceYears')} />
              </Field>
            </div>
          </Section>
          <Section title="What you teach" body="Subjects and boards decide which schools see you in their shortlist.">
            <Field label="Subjects" id={ids.subjects} hint="Separate with commas">
              <Input id={ids.subjects} value={form.subjects} onChange={set('subjects')} aria-invalid={bad('subjects')} />
            </Field>
            <div role="group" aria-label="Boards you have taught">
              <p className="mb-2 text-sm font-semibold">Boards you have taught</p>
              <div className="flex flex-wrap gap-2">
                {BOARDS.map((b) => {
                  const on = form.boards.includes(b);
                  return (
                    <button
                      key={b}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setForm((f) => ({ ...f, boards: on ? f.boards.filter((x) => x !== b) : [...f.boards, b as Board] }))}
                      className={cn('inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:border-primary/40')}
                    >
                      {on ? <CircleCheck className="size-4" aria-hidden="true" /> : null}
                      {BOARD_LABEL[b]}
                    </button>
                  );
                })}
              </div>
            </div>
            <Field label="Qualifications" id={ids.quals} hint="One per line: degree, B.Ed., CTET or TET">
              <Textarea id={ids.quals} value={form.qualifications} onChange={set('qualifications')} rows={3} aria-invalid={bad('qualifications')} />
            </Field>
            <Field label="About your teaching" id={ids.about} hint="Three or four sentences. What results, what clubs, what you are proud of.">
              <Textarea id={ids.about} value={form.about} onChange={set('about')} rows={4} maxLength={2000} aria-invalid={bad('about')} />
            </Field>
          </Section>
          <Section title="What you expect" body="Only shown to schools you apply to.">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field label="Expected monthly salary (₹)" id={ids.pay} hint={form.expectedMonthly ? `${shortRupees(Number.parseInt(form.expectedMonthly.replace(/[^0-9]/g, '') || '0', 10))} a month` : 'Leave blank to discuss'}>
                <Input id={ids.pay} inputMode="numeric" value={form.expectedMonthly} onChange={set('expectedMonthly')} aria-invalid={bad('expectedMonthly')} />
              </Field>
              <Field label="Notice period (days)" id={ids.notice}>
                <Input id={ids.notice} inputMode="numeric" value={form.noticeDays} onChange={set('noticeDays')} aria-invalid={bad('noticeDays')} />
              </Field>
            </div>
          </Section>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Button type="submit" variant="cta" size="lg" disabled={state.kind === 'saving'}>
              {state.kind === 'saving' ? <Spinner className="size-5" /> : null}
              Save profile
            </Button>
            <Appear show={state.kind === 'saved'}>
              <p role="status" className="inline-flex items-center gap-2 text-sm font-semibold text-success">
                <CircleCheck className="size-4" aria-hidden="true" /> Saved. Schools will see this on your next application.
              </p>
            </Appear>
          </div>
          <Appear show={state.kind === 'error'}>
            <p role="alert" className="mt-4 rounded-control bg-highlight px-4 py-3 text-sm font-medium text-highlight-foreground">
              {state.kind === 'error' ? state.text : ''}
            </p>
          </Appear>
        </form>

        <div className="space-y-5">
          <PhotoCard candidate={candidate} />
          <ResumeCard candidate={candidate} />
          <a href="/me/applications" className="group flex items-center justify-between gap-4 rounded-card border bg-card p-5 shadow-soft transition-[box-shadow,border-color] hover:border-primary/30 hover:shadow-card">
            <span>
              <span className="block font-bold">Your applications</span>
              <span className="text-sm text-muted-foreground">Every reply, on one timeline</span>
            </span>
            <span className="grid size-10 place-items-center rounded-full bg-accent text-accent-foreground transition-colors group-hover:bg-cta group-hover:text-cta-foreground">
              <ArrowRight className="size-[18px]" aria-hidden="true" />
            </span>
          </a>
          <div className="rounded-card border border-dashed p-5 text-sm leading-relaxed text-muted-foreground">
            Signed in as <strong className="text-foreground">{candidate.email ?? candidate.phone}</strong>. If you teach on our LMS too, it is the same account.
          </div>
        </div>
      </PageWrap>
    </>
  );
}

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

const PHOTO_ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];

function PhotoCard({ candidate }: { candidate: Candidate }) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const done = (data: Candidate) => client.setQueryData(['me'], { ok: true, data });
  const upload = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    setProblem(null);
    if (!PHOTO_ACCEPT.includes(file.type)) {
      setProblem('A photo must be a JPEG, PNG or WebP picture.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setProblem('That photo is over 8 MB. Choose a smaller one.');
      return;
    }
    setBusy('upload');
    const form = new FormData();
    form.set('file', file, file.name);
    const outcome = await postForm<Candidate>('/api/careers/me/photo', form);
    setBusy(null);
    if (!outcome.ok) {
      setProblem(outcome.error === 'fields' ? 'A photo must be a JPEG, PNG or WebP picture under 8 MB.' : errorText(outcome.error));
      return;
    }
    done(outcome.data);
  };
  const remove = async () => {
    setProblem(null);
    setBusy('remove');
    const outcome = await postJson<Candidate>('/api/careers/me/photo/remove', {});
    setBusy(null);
    if (!outcome.ok) {
      setProblem(errorText(outcome.error));
      return;
    }
    done(outcome.data);
  };
  const photo = candidate.photo;
  return (
    <section className="rounded-card border bg-card p-5 shadow-soft" aria-labelledby="photo-h" data-part="photo-card">
      <h2 id="photo-h" className="font-bold">
        Photo
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Optional. Schools see it on your application. A clear, recent photo of your face works best.</p>
      <div className="mt-4 flex items-center gap-4">
        <span className="grid size-20 flex-none place-items-center overflow-hidden rounded-full bg-accent text-2xl font-semibold text-accent-foreground">
          {photo ? (
            <img src={photoSrc(photo)} alt="Your photo" className="size-full object-cover" data-part="photo-preview" />
          ) : (
            <Camera className="size-7 text-primary" aria-hidden="true" />
          )}
        </span>
        <div className="flex min-w-0 flex-col items-start gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={busy !== null} onClick={() => input.current?.click()} data-action="photo-upload">
            {busy === 'upload' ? <Spinner className="size-4" /> : <Upload className="size-4" aria-hidden="true" />}
            {busy === 'upload' ? 'Uploading…' : photo ? 'Replace photo' : 'Upload a photo'}
          </Button>
          {photo ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void remove()}
              data-action="photo-remove"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground underline-offset-4 hover:text-destructive hover:underline disabled:opacity-50"
            >
              {busy === 'remove' ? <Spinner className="size-4" /> : <Trash2 className="size-4" aria-hidden="true" />} Remove
            </button>
          ) : (
            <span className="text-xs text-muted-foreground">JPEG, PNG or WebP, up to 8 MB</span>
          )}
        </div>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Photo file" onChange={(e) => void upload(e.target.files?.[0])} />
      {photo ? <p className="mt-3 text-xs text-muted-foreground">A new photo goes with your next applications. Ones already sent keep the photo they went with.</p> : null}
      <Appear show={problem !== null}>
        <p role="alert" className="mt-3 rounded-control bg-highlight px-4 py-3 text-sm font-medium text-highlight-foreground">
          {problem}
        </p>
      </Appear>
    </section>
  );
}

function ResumeCard({ candidate }: { candidate: Candidate }) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    if (file.size > 5 * 1024 * 1024) {
      setProblem('That file is over 5 MB. Save it as a smaller PDF and try again.');
      return;
    }
    if (!/\.(pdf|docx?)$/i.test(file.name)) {
      setProblem('A resume must be a PDF or a Word document.');
      return;
    }
    setBusy(true);
    const form = new FormData();
    form.set('file', file, file.name);
    const outcome = await postForm<Candidate>('/api/careers/me/resume', form);
    setBusy(false);
    if (!outcome.ok) {
      setProblem(outcome.error === 'fields' ? 'A resume must be a PDF or Word document under 5 MB.' : errorText(outcome.error));
      return;
    }
    client.setQueryData(['me'], { ok: true, data: outcome.data });
  };
  const r = candidate.resume;
  return (
    <section className="rounded-card border bg-card p-5 shadow-soft" aria-labelledby="resume-h">
      <h2 id="resume-h" className="font-bold">
        Resume
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Goes with every application. PDF or Word, up to 5 MB.</p>
      {r ? (
        <div className="mt-4 flex items-center gap-3 rounded-[18px] bg-accent p-4">
          <span className="grid size-11 flex-none place-items-center rounded-[14px] bg-primary text-primary-foreground">
            <FileCheck2 className="size-5" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-accent-foreground">{r.fileName}</span>
            <span className="text-xs text-accent-foreground/75">
              {kb(r.sizeBytes)} · added {shortDate(r.uploadedAt)}
            </span>
          </span>
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void upload(e.dataTransfer.files[0]);
        }}
        disabled={busy}
        className={cn(
          'mt-4 flex w-full flex-col items-center gap-2 rounded-[18px] border-2 border-dashed px-4 py-7 text-center transition-colors',
          over ? 'border-primary bg-accent' : 'border-input hover:border-primary/50 hover:bg-muted',
        )}
      >
        {busy ? <Spinner className="size-6 text-primary" /> : r ? <FileText className="size-6 text-primary" aria-hidden="true" /> : <Upload className="size-6 text-primary" aria-hidden="true" />}
        <span className="text-sm font-bold">{busy ? 'Uploading…' : r ? 'Replace your resume' : 'Upload your resume'}</span>
        <span className="text-xs text-muted-foreground">Drop it here, or tap to choose</span>
      </button>
      <input ref={input} type="file" accept=".pdf,.doc,.docx,application/pdf" className="sr-only" tabIndex={-1} aria-label="Resume file" onChange={(e) => void upload(e.target.files?.[0])} />
      <Appear show={problem !== null}>
        <p role="alert" className="mt-3 rounded-control bg-highlight px-4 py-3 text-sm font-medium text-highlight-foreground">
          {problem}
        </p>
      </Appear>
    </section>
  );
}

export function ProfileSkeleton() {
  return (
    <>
      <Band className="-mt-16 pt-16">
        <PageWrap className="flex items-end justify-between gap-8 pb-14 pt-10">
          <div className="flex items-end gap-5">
            <Skeleton className="size-24 rounded-[26px] bg-white/10" />
            <div className="space-y-3">
              <Skeleton className="h-3 w-24 bg-white/10" />
              <Skeleton className="h-12 w-72 bg-white/10" />
              <Skeleton className="h-4 w-56 bg-white/10" />
            </div>
          </div>
          <Skeleton className="h-[108px] w-72 rounded-[24px] bg-white/10 max-sm:hidden" />
        </PageWrap>
      </Band>
      <PageWrap className="grid-cols-[minmax(0,1fr)] grid gap-8 py-14 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Skeleton className="h-[720px] rounded-card" />
        <div className="space-y-5">
          <Skeleton className="h-72 rounded-card" />
          <Skeleton className="h-20 rounded-card" />
        </div>
      </PageWrap>
    </>
  );
}
