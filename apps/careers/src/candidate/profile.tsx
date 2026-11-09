'use client';

/**
 * The candidate's profile: who they are, every job, degree and teaching
 * qualification one entry at a time, what they teach, what they are looking
 * for, and the photo and resume every application carries (S4-API-58). A ring
 * shows how complete it is, because a complete profile is what a school
 * opens first.
 *
 * The whole profile is saved with one button. Jobs, degrees and training are
 * edited in place in profile-entries.tsx; years of experience and the
 * qualification lines are worked out by the API from them.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation.js';
import { ArrowRight, Camera, ChevronDown, CircleCheck, FileCheck2, FileText, MapPin, Trash2, Upload } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { Candidate, JobSummary, MissingItem, EducationEntry, ExperienceEntry, Gender, ProfileInput, TrainingEntry } from '../careers-api.ts';
import { BOARDS, JOB_TYPES, ROLES, completeness, photoSrc, shortRupees } from '../careers-api.ts';
import { errorText } from '../auth/sign-in.tsx';
import { postForm, postJson } from '../auth/client.ts';
import { BOARD_LABEL, GENDER_LABEL, ROLE_SHORT, TYPE_LABEL } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Input, Textarea } from '../ui/input.tsx';
import { AnimatePresence, Appear, FadeIn, ListEntry, ProgressRing, Spinner } from '../ui/motion.tsx';
import { Band, PageWrap } from '../ui/parts.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { TagInput } from '../ui/tag-input.tsx';
import { EducationSection, ExperienceSection, TrainingSection, type Flag } from './profile-entries.tsx';
import { Field, Section, Segmented, SwitchRow, ToggleChip } from './profile-parts.tsx';
import { MatchedJobs } from './matched-jobs.tsx';
import { WithRead, nameInitials, shortDate, useMe } from './shared.tsx';

/** openings: a pool of open jobs from the board, read by the page on the server; the header shows those that fit. */
export function ProfileScreen({ openings = [] }: { openings?: JobSummary[] }) {
  const me = useMe();
  return (
    <WithRead query={me} skeleton={<ProfileSkeleton />} next="/me">
      {(candidate) => <Profile candidate={candidate} openings={openings} />}
    </WithRead>
  );
}

const LANGUAGES = ['English', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Odia', 'Punjabi', 'Urdu'] as const;
const SKILLS = ['Smart class', 'Lab handling', 'Olympiad coaching', 'Google Classroom', 'Sports coaching', 'Art & craft'] as const;

type EntrySection = 'experience' | 'education' | 'training';

/** 'experience.1' or 'training.0.name' -> the entry card to mark. Other fields are not entries. */
const entryOf = (field: string | undefined): { section: EntrySection; index: number; part: string | null } | null => {
  const hit = field ? /^(experience|education|training)\.(\d+)(?:\.(\w+))?$/.exec(field) : null;
  return hit ? { section: hit[1] as EntrySection, index: Number(hit[2]), part: hit[3] ?? null } : null;
};

const rupeesOrNull = (s: string): number | null => {
  const digits = s.replace(/[^0-9]/g, '');
  return digits ? Number.parseInt(digits, 10) : null;
};

/** The latest date of birth that is still 18 years ago, as the date box wants it. */
const eighteenYearsAgo = (): string => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - 18);
  return d.toISOString().slice(0, 10);
};

const MISSING_SHOWN = 3;

/** Scrolls to a part of the profile and puts the cursor in its first control. */
function goTo(section: string) {
  const el = document.getElementById(`profile-${section}`);
  if (!el) return;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  el.querySelector<HTMLElement>('input, textarea, button')?.focus({ preventScroll: true });
}

/** What is left to reach 100%, three at a time, each a shortcut to where it is filled in. */
function MissingList({ missing }: { missing: MissingItem[] }) {
  const [all, setAll] = useState(false);
  if (missing.length === 0) return null;
  const shown = all ? missing : missing.slice(0, MISSING_SHOWN);
  const more = missing.length - MISSING_SHOWN;
  return (
    <div className="mt-4 border-t border-white/12 pt-3">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-white/55">To reach 100%</p>
      <ul className="mt-1">
        <AnimatePresence initial={false}>
          {shown.map((m) => (
            <ListEntry key={m.key}>
              <button
                type="button"
                onClick={() => goTo(m.section)}
                className="group flex min-h-11 w-full items-center justify-between gap-3 rounded-control px-2 py-2 text-left text-sm font-semibold text-white/90 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-white/40"
              >
                <span className="min-w-0">{m.label}</span>
                <span className="flex-none rounded-full bg-cta px-2 py-0.5 text-xs font-bold text-cta-foreground">+{m.weight}%</span>
              </button>
            </ListEntry>
          ))}
        </AnimatePresence>
      </ul>
      {more > 0 ? (
        <button
          type="button"
          onClick={() => setAll(!all)}
          aria-expanded={all}
          className="mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 text-sm font-semibold text-white/70 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-white/40"
        >
          {all ? 'Show fewer' : `+${more} more`}
          <ChevronDown className={cn('size-4 transition-transform', all && 'rotate-180')} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

function Profile({ candidate, openings }: { candidate: Candidate; openings: JobSummary[] }) {
  const client = useQueryClient();
  const router = useRouter();
  const [form, setForm] = useState({
    fullName: candidate.fullName,
    headline: candidate.headline,
    city: candidate.city,
    gender: candidate.gender,
    dateOfBirth: candidate.dateOfBirth ?? '',
    experience: candidate.experience,
    education: candidate.education,
    training: candidate.training,
    subjects: candidate.subjects,
    boards: candidate.boards,
    languages: candidate.languages,
    skills: candidate.skills,
    about: candidate.about,
    roles: candidate.preferences.roles,
    jobTypes: candidate.preferences.jobTypes,
    cities: candidate.preferences.cities,
    willingToRelocate: candidate.preferences.willingToRelocate,
    currentMonthly: candidate.currentMonthly === null ? '' : String(candidate.currentMonthly),
    expectedMonthly: candidate.expectedMonthly === null ? '' : String(candidate.expectedMonthly),
    noticeDays: String(candidate.noticeDays),
  });
  const [state, setState] = useState<{ kind: 'idle' | 'saving' | 'saved' } | { kind: 'error'; text: string; field?: string }>({ kind: 'idle' });
  const [flag, setFlag] = useState<{ section: EntrySection; index: number; text: string } | null>(null);
  // Which entry editors are open: their drafts are not in the profile until saved.
  const open = useRef(new Set<string>());
  const reportOpen = (name: string) => (isOpen: boolean) => {
    if (isOpen) open.current.add(name);
    else open.current.delete(name);
  };
  const onJobs = useCallback(reportOpen('job'), []);
  const onDegrees = useCallback(reportOpen('degree'), []);
  const onTraining = useCallback(reportOpen('training'), []);

  const up = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setFlag(null);
    if (state.kind !== 'saving') setState({ kind: 'idle' });
  };
  const text = (k: 'fullName' | 'headline' | 'city' | 'dateOfBirth' | 'about' | 'currentMonthly' | 'expectedMonthly' | 'noticeDays') => (e: { target: { value: string } }) => up(k, e.target.value);
  const ids = { name: useId(), headline: useId(), city: useId(), dob: useId(), subjects: useId(), languages: useId(), skills: useId(), about: useId(), cities: useId(), relocate: useId(), now: useId(), pay: useId(), notice: useId() };
  const { score, missing } = completeness(candidate);

  // The entry the API named is scrolled to, so the reason is in front of the reader.
  useEffect(() => {
    if (!flag) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(`entry-${flag.section}-${flag.index}`)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
  }, [flag]);

  // A link from a job's "Your fit" panel lands on the part of the profile it names (#profile-training).
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#profile-')) goTo(hash.slice('#profile-'.length));
  }, []);

  const save = async () => {
    setFlag(null);
    if (open.current.size > 0) {
      setState({ kind: 'error', text: 'You have a job, degree or training entry open. Save it or cancel it, then save your profile.' });
      return;
    }
    setState({ kind: 'saving' });
    const body: ProfileInput = {
      fullName: form.fullName,
      headline: form.headline,
      city: form.city,
      gender: form.gender,
      dateOfBirth: form.dateOfBirth || null,
      subjects: form.subjects,
      boards: form.boards,
      about: form.about,
      expectedMonthly: rupeesOrNull(form.expectedMonthly),
      noticeDays: Number.parseInt(form.noticeDays || '0', 10),
      education: form.education,
      training: form.training,
      experience: form.experience,
      languages: form.languages,
      skills: form.skills,
      preferences: { roles: form.roles, jobTypes: form.jobTypes, cities: form.cities, willingToRelocate: form.willingToRelocate },
      currentMonthly: rupeesOrNull(form.currentMonthly),
    };
    const outcome = await postJson<Candidate>('/api/careers/me/profile', body);
    if (!outcome.ok) {
      const why = typeof outcome.detail?.['message'] === 'string' ? outcome.detail['message'] : null;
      const entry = entryOf(outcome.field);
      if (entry) {
        const label = entry.section === 'experience' ? 'jobs' : entry.section === 'education' ? 'degrees' : 'training';
        setFlag({ section: entry.section, index: entry.index, text: why ?? (entry.part ? `Check the ${entry.part} on this entry.` : 'This entry needs another look.') });
        setState({ kind: 'error', text: `One of your ${label} needs another look. It is marked below.`, ...(outcome.field ? { field: outcome.field } : {}) });
        return;
      }
      setState({ kind: 'error', text: outcome.error === 'fields' ? (why ?? 'Check the highlighted field and try again.') : errorText(outcome.error), ...(outcome.field ? { field: outcome.field } : {}) });
      return;
    }
    client.setQueryData(['me'], { ok: true, data: outcome.data });
    // The save rewrote the header's who cookie; redraw the header with the name.
    router.refresh();
    setState({ kind: 'saved' });
  };
  const bad = (f: string) => (state.kind === 'error' && state.field === f) || undefined;
  const flagFor = (section: EntrySection): Flag => (flag?.section === section ? { index: flag.index, text: flag.text } : null);
  const pay = rupeesOrNull(form.expectedMonthly);
  const maxRoles = 6;

  return (
    <>
      <Band className="-mt-16 pt-16">
        <MatchedJobs candidate={candidate} jobs={openings} />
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
              {candidate.currentSchool ? (
                <p className="mt-1 text-sm text-white/60" data-part="hero-current">
                  {candidate.currentTitle ? `${candidate.currentTitle} at ` : 'At '}
                  {candidate.currentSchool}
                </p>
              ) : null}
            </div>
          </FadeIn>
          <div className="w-full rounded-[24px] border border-white/12 bg-white/[0.06] p-4 text-white backdrop-blur sm:w-[22rem]" data-part="completeness">
            <div className="flex items-center gap-4">
              <span className="relative grid flex-none place-items-center">
                <ProgressRing value={score} size={76} stroke={7} label={`Profile ${score}% complete`} />
                <span className="display absolute text-lg font-semibold">{score}%</span>
              </span>
              <span>
                <span className="block font-bold">{score === 100 ? 'Profile complete' : 'Almost there'}</span>
                <span className="block text-sm text-white/65">{score === 100 ? 'Schools see everything they need.' : 'Complete profiles are opened first.'}</span>
              </span>
            </div>
            <MissingList missing={missing} />
          </div>
        </PageWrap>
      </Band>

      <PageWrap className="grid-cols-[minmax(0,1fr)] grid gap-8 py-10 sm:py-14 lg:grid-cols-[minmax(0,1fr)_360px]">
        <form
          className="min-w-0 rounded-card border bg-card p-5 shadow-soft sm:p-8"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          noValidate
        >
          <Section id="profile-about" title="About you" body="Your name as it is on your certificates, and the one line a school reads first.">
            <Field label="Full name" id={ids.name}>
              <Input id={ids.name} value={form.fullName} onChange={text('fullName')} autoComplete="name" aria-invalid={bad('fullName')} />
            </Field>
            <Field label="Headline" id={ids.headline} hint="For example: PGT Physics · 7 years with CBSE board classes">
              <Input id={ids.headline} value={form.headline} onChange={text('headline')} maxLength={140} aria-invalid={bad('headline')} />
            </Field>
            <Field label="City" id={ids.city}>
              <Input id={ids.city} value={form.city} onChange={text('city')} autoComplete="address-level2" aria-invalid={bad('city')} />
            </Field>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field label="Gender" optional>
                <Segmented<Gender | 'none'>
                  label="Gender"
                  value={form.gender ?? 'none'}
                  options={[
                    { value: 'female', label: GENDER_LABEL.female },
                    { value: 'male', label: GENDER_LABEL.male },
                    { value: 'other', label: GENDER_LABEL.other },
                    { value: 'none', label: 'Prefer not to say' },
                  ]}
                  onChange={(v) => up('gender', v === null || v === 'none' ? null : v)}
                />
              </Field>
              <Field label="Date of birth" id={ids.dob} optional>
                <Input id={ids.dob} type="date" value={form.dateOfBirth} onChange={text('dateOfBirth')} max={eighteenYearsAgo()} min="1950-01-01" autoComplete="bday" aria-invalid={bad('dateOfBirth')} />
              </Field>
            </div>
            <p className="-mt-2 text-xs text-muted-foreground">Both are optional. Schools see them only on applications you send, and never filter on them.</p>
          </Section>

          <Section id="profile-experience" title="Experience" body="Every school you have taught at, newest first. Working in more than one school at the same time is fine.">
            <ExperienceSection value={form.experience} onChange={(v: ExperienceEntry[]) => up('experience', v)} flag={flagFor('experience')} onEditing={onJobs} />
          </Section>

          <Section id="profile-education" title="Education" body="Your degrees, from the latest back to Class 12.">
            <EducationSection value={form.education} onChange={(v: EducationEntry[]) => up('education', v)} flag={flagFor('education')} onEditing={onDegrees} />
          </Section>

          <Section id="profile-training" title="Teacher training and eligibility" body="B.Ed., D.El.Ed., CTET, state TET and the like. Schools often filter on these.">
            <TrainingSection value={form.training} onChange={(v: TrainingEntry[]) => up('training', v)} flag={flagFor('training')} onEditing={onTraining} />
          </Section>

          <Section id="profile-teach" title="What you teach" body="Subjects and boards decide which schools see you in their shortlist.">
            <Field label="Subjects" id={ids.subjects} hint="Type a subject and press Enter">
              <TagInput id={ids.subjects} label="subjects" value={form.subjects} onChange={(v) => up('subjects', v)} max={20} placeholder="Physics, Mathematics" invalid={bad('subjects')} />
            </Field>
            <Field label="Boards you have taught">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Boards you have taught">
                {BOARDS.map((b) => (
                  <ToggleChip key={b} on={form.boards.includes(b)} onClick={() => up('boards', form.boards.includes(b) ? form.boards.filter((x) => x !== b) : [...form.boards, b])}>
                    {BOARD_LABEL[b]}
                  </ToggleChip>
                ))}
              </div>
            </Field>
            <Field label="Languages you can teach in" id={ids.languages} hint="Up to 10">
              <TagInput id={ids.languages} label="languages" value={form.languages} onChange={(v) => up('languages', v)} max={10} maxLength={40} suggestions={LANGUAGES} placeholder="English" invalid={bad('languages')} />
            </Field>
            <Field label="Skills" id={ids.skills} hint="Up to 20">
              <TagInput id={ids.skills} label="skills" value={form.skills} onChange={(v) => up('skills', v)} max={20} suggestions={SKILLS} placeholder="Smart class" invalid={bad('skills')} />
            </Field>
            <Field label="About your teaching" id={ids.about} hint="Three or four sentences. What results, what clubs, what you are proud of.">
              <Textarea id={ids.about} value={form.about} onChange={text('about')} rows={4} maxLength={2000} aria-invalid={bad('about')} />
            </Field>
          </Section>

          <Section id="profile-prefs" title="Job preferences" body="What you are looking for. Pay is only shown to schools you apply to.">
            <Field label={`Roles you want (up to ${maxRoles})`}>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Roles you want">
                {ROLES.map((r) => {
                  const on = form.roles.includes(r);
                  return (
                    <ToggleChip key={r} on={on} disabled={!on && form.roles.length >= maxRoles} onClick={() => up('roles', on ? form.roles.filter((x) => x !== r) : [...form.roles, r])}>
                      {ROLE_SHORT[r]}
                    </ToggleChip>
                  );
                })}
              </div>
            </Field>
            <Field label="Job types">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Job types you want">
                {JOB_TYPES.map((t) => (
                  <ToggleChip key={t} on={form.jobTypes.includes(t)} onClick={() => up('jobTypes', form.jobTypes.includes(t) ? form.jobTypes.filter((x) => x !== t) : [...form.jobTypes, t])}>
                    {TYPE_LABEL[t]}
                  </ToggleChip>
                ))}
              </div>
            </Field>
            <Field label="Cities you would work in" id={ids.cities} hint="Up to 10">
              <TagInput id={ids.cities} label="cities" value={form.cities} onChange={(v) => up('cities', v)} max={10} placeholder="Pune" invalid={bad('preferences.cities')} />
            </Field>
            <SwitchRow id={ids.relocate} checked={form.willingToRelocate} onChange={(v) => up('willingToRelocate', v)} title="Willing to relocate" hint="Schools in other cities can reach you." />
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
              <Field label="Current monthly salary (₹)" id={ids.now} optional>
                <Input id={ids.now} inputMode="numeric" value={form.currentMonthly} onChange={text('currentMonthly')} aria-invalid={bad('currentMonthly')} />
              </Field>
              <Field label="Expected monthly salary (₹)" id={ids.pay} hint={pay ? `${shortRupees(pay)} a month` : 'Leave blank to discuss'}>
                <Input id={ids.pay} inputMode="numeric" value={form.expectedMonthly} onChange={text('expectedMonthly')} aria-invalid={bad('expectedMonthly')} />
              </Field>
              <Field label="Notice period (days)" id={ids.notice}>
                <Input id={ids.notice} inputMode="numeric" value={form.noticeDays} onChange={text('noticeDays')} aria-invalid={bad('noticeDays')} />
              </Field>
            </div>
          </Section>

          <div className="sticky bottom-0 -mx-5 mt-8 rounded-b-card border-t bg-card/95 px-5 py-4 backdrop-blur sm:-mx-8 sm:px-8">
            <div className="flex flex-wrap items-center gap-4">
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
          </div>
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
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The header shows the photo too: its who cookie changed with this response.
  const done = (data: Candidate) => {
    client.setQueryData(['me'], { ok: true, data });
    router.refresh();
  };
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
    <section id="profile-photo" className="rounded-card border bg-card p-5 shadow-soft" aria-labelledby="photo-h" data-part="photo-card">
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
      {photo ? <p className="mt-3 text-xs text-muted-foreground">Schools you have applied to see this photo too. Change or remove it at any time.</p> : null}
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
    <section id="profile-resume" className="rounded-card border bg-card p-5 shadow-soft" aria-labelledby="resume-h">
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
        <div className="space-y-0 rounded-card border bg-card p-5 shadow-soft sm:p-8">
          {[
            ['h-24', 'h-11', 'h-11', 'h-11'],
            ['h-16', 'h-20', 'h-20'],
            ['h-16', 'h-28'],
            ['h-16', 'h-28'],
            ['h-16', 'h-11', 'h-11', 'h-11'],
            ['h-16', 'h-11', 'h-11', 'h-11'],
          ].map((rows, i) => (
            <div key={i} className="grid grid-cols-1 gap-6 border-b py-8 first:pt-0 last:border-b-0 md:grid-cols-[220px_minmax(0,1fr)]">
              <div className="space-y-2">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-4 w-44" />
              </div>
              <div className="space-y-4">
                {rows.slice(1).map((h, j) => (
                  <Skeleton key={j} className={`${h} rounded-control`} />
                ))}
              </div>
            </div>
          ))}
          <Skeleton className="mt-6 h-12 w-40 rounded-button" />
        </div>
        <div className="space-y-5">
          <Skeleton className="h-72 rounded-card" />
          <Skeleton className="h-20 rounded-card" />
        </div>
      </PageWrap>
    </>
  );
}
