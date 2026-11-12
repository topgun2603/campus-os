'use client';

/**
 * The studio's Profile page, editable (S4-PUB-09): the card a learner sees,
 * an Edit button that turns it into a form in place, and a photograph upload
 * with its own progress and errors. The legal name, state and number stay
 * read-only - KYC and past bills of supply were made out from them.
 *
 * StudioAvatar is the one face of the creator: the sidebar and the profile
 * card both draw it, so they never disagree. The photograph when there is
 * one, otherwise the first letter of the same name.
 */
import { CalendarDays, Camera, Check, Loader2, MapPin, PenLine, Plus, ShieldCheck, Smartphone, UserRound, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { postForm, postJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Alert, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Reveal } from '../ui/motion.tsx';
import type { ProfileForm, StudioProfile } from './kyc.ts';
import { PROFILE_LIMITS, checkProfile, maskPhone } from './kyc.ts';
import type { StudioStrings } from './strings.ts';

/** Fired when the photograph changes, so every avatar on the page reloads it. */
const PHOTO_EVENT = 'studio:photo';

export function StudioAvatar({ name, version, className }: { name: string; version?: string | null; className?: string }) {
  const [v, setV] = useState<string | null | undefined>(version);
  const [failed, setFailed] = useState(false);
  useEffect(() => setV(version), [version]);
  useEffect(() => {
    const on = (e: Event) => {
      setFailed(false);
      setV((e as CustomEvent<string | null>).detail);
    };
    window.addEventListener(PHOTO_EVENT, on);
    return () => window.removeEventListener(PHOTO_EVENT, on);
  }, []);
  const img = useRef<HTMLImageElement>(null);
  const initial = name.trim().charAt(0).toUpperCase();
  // The sidebar does not know the version: it asks once, and falls back to the
  // letter on a 404. The profile card knows, and asks only when there is one.
  const tryPhoto = v !== null && !failed;
  // A server-rendered image can fail before React attaches onError; catch that on mount.
  useEffect(() => {
    const el = img.current;
    if (el && el.complete && el.naturalWidth === 0) setFailed(true);
  }, [tryPhoto, v]);
  return (
    <span className={cn('relative flex flex-none items-center justify-center overflow-hidden bg-primary font-extrabold text-primary-foreground', className)} aria-hidden="true">
      {initial || <UserRound className="size-1/2" />}
      {tryPhoto ? (
        <img
          ref={img}
          src={`/api/studio/photo${v ? `?v=${encodeURIComponent(v)}` : ''}`}
          alt=""
          className="absolute inset-0 size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : null}
    </span>
  );
}

const fieldError = (s: StudioStrings, problem: string | undefined, field: keyof ProfileForm): string | null => {
  if (!problem) return null;
  if (problem === 'required') return s.profileErrRequired;
  if (problem === 'many') return s.profileErrManySubjects(PROFILE_LIMITS.subjects);
  if (field === 'bio') return s.profileErrLong(PROFILE_LIMITS.bio);
  if (field === 'subjects') return s.profileErrLong(PROFILE_LIMITS.subject);
  return s.profileErrLong(PROFILE_LIMITS.displayName);
};

const dateOf = (iso: string): string | null => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

export function ProfileEditor({ s, initial }: { s: StudioStrings; initial: StudioProfile }) {
  const [profile, setProfile] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);

  return (
    <div data-view="profile">
      <div className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[clamp(1.75rem,1.2rem+2vw,2.5rem)] font-extrabold leading-tight tracking-tight">{s.profileTitle}</h1>
          <p className="mt-2 max-w-2xl text-pretty text-muted-foreground">{s.profileBody}</p>
        </div>
        {editing ? null : (
          <Button onClick={() => { setEditing(true); setSaved(false); }} data-action="edit-profile">
            <PenLine aria-hidden="true" />
            {s.profileEdit}
          </Button>
        )}
      </div>
      {saved ? (
        <Alert tone="success" title={s.profileSaved} className="mb-6">
          {s.profileSavedBody}
        </Alert>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] xl:items-start">
        <Reveal>
          {editing ? (
            <ProfileFormCard
              s={s}
              profile={profile}
              onCancel={() => setEditing(false)}
              onSaved={(next) => {
                setProfile(next);
                setEditing(false);
                setSaved(true);
              }}
            />
          ) : (
            <ProfileCard s={s} profile={profile} />
          )}
        </Reveal>
        <Reveal delay={0.06}>
          <PhotoCard
            s={s}
            profile={profile}
            onChanged={(next) => {
              setProfile(next);
              window.dispatchEvent(new CustomEvent(PHOTO_EVENT, { detail: next.photoUpdatedAt }));
            }}
          />
        </Reveal>
      </div>
    </div>
  );
}

function CoverBand() {
  return (
    <div className="cover-0 relative h-28 sm:h-32" aria-hidden="true">
      <svg className="absolute inset-0 size-full" viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice">
        <circle cx="360" cy="10" r="70" fill="rgba(255,255,255,0.10)" />
        <path d="M0 96 Q100 60 200 90 T400 80" stroke="rgba(255,255,255,0.18)" strokeWidth="2" fill="none" />
      </svg>
    </div>
  );
}

function ProfileCard({ s, profile }: { s: StudioStrings; profile: StudioProfile }) {
  const rows: { Icon: LucideIcon; label: string; value: string; hint?: string }[] = [
    { Icon: ShieldCheck, label: s.legalNameProfile, value: profile.legalName, hint: s.legalNameProfileHint },
    { Icon: MapPin, label: s.stateLabel, value: profile.stateName },
    { Icon: Smartphone, label: s.mobile, value: maskPhone(profile.phone) },
    { Icon: CalendarDays, label: s.memberSince, value: dateOf(profile.createdAt) ?? '' },
  ];
  return (
    <section className="overflow-hidden rounded-card border bg-card shadow-soft" aria-labelledby="profile-name">
      <CoverBand />
      <div className="px-6 pb-6 sm:px-8 sm:pb-8">
        <StudioAvatar
          name={profile.legalName}
          version={profile.photoUpdatedAt}
          className="-mt-10 size-20 rounded-[24px] border-4 border-card text-3xl shadow-card"
        />
        <h2 id="profile-name" className="mt-4 text-2xl font-extrabold tracking-tight">
          {profile.displayName}
        </h2>
        {profile.subjects.length > 0 ? (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label={s.profileSubjects}>
            {profile.subjects.map((x) => (
              <li key={x}>
                <Badge variant="secondary">{x}</Badge>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-5 rounded-[18px] bg-muted/60 p-4">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">{s.profileBio}</p>
          {profile.bio ? (
            <p className="mt-2 whitespace-pre-line text-pretty leading-relaxed">{profile.bio}</p>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">{s.profileBioEmpty}</p>
          )}
        </div>
        <dl className="mt-5 divide-y">
          {rows
            .filter((r) => r.value)
            .map(({ Icon, label, value, hint }) => (
              <div key={label} className="flex gap-4 py-4">
                <Icon className="mt-0.5 size-5 flex-none text-primary" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 break-words font-semibold">{value}</dd>
                  {hint ? <p className="mt-1 text-[13px] text-muted-foreground">{hint}</p> : null}
                </div>
              </div>
            ))}
        </dl>
      </div>
    </section>
  );
}

function ProfileFormCard({
  s,
  profile,
  onCancel,
  onSaved,
}: {
  s: StudioStrings;
  profile: StudioProfile;
  onCancel: () => void;
  onSaved: (p: StudioProfile) => void;
}) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio ?? '');
  const [subjects, setSubjects] = useState<string[]>(profile.subjects);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<Partial<Record<keyof ProfileForm, string>>>({});

  const addSubject = () => {
    const label = draft.trim().replace(/\s+/g, ' ');
    if (!label) return;
    if (!subjects.some((x) => x.toLowerCase() === label.toLowerCase())) setSubjects([...subjects, label]);
    setDraft('');
  };
  const onDraftKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addSubject();
    }
  };

  const save = async () => {
    const pending = draft.trim() ? [...subjects, draft.trim()] : subjects;
    const form: ProfileForm = { displayName, bio, subjects: pending };
    const local = checkProfile(form);
    setProblems(local);
    if (Object.keys(local).length > 0) return;
    setBusy(true);
    setError(null);
    const r = await postJson<{ profile: StudioProfile }>('/api/studio/profile', form);
    setBusy(false);
    if (r.ok) {
      onSaved(r.data.profile);
      return;
    }
    if (r.error === 'expired') {
      window.location.assign(`/sign-in?as=teacher&reason=expired&next=${encodeURIComponent(location.pathname)}`);
      return;
    }
    const fields = (r.detail?.['fields'] ?? {}) as Partial<Record<keyof ProfileForm, string>>;
    if (Object.keys(fields).length > 0) setProblems(fields);
    setError(s.err[r.error] ?? s.err['server'] ?? '');
  };

  return (
    <section className="overflow-hidden rounded-card border bg-card shadow-soft" aria-labelledby="edit-h" data-view="profile-edit">
      <div className="border-b bg-muted/40 px-6 py-4 sm:px-8">
        <h2 id="edit-h" className="text-lg font-extrabold tracking-tight">
          {s.profileEditTitle}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{s.profileEditBody}</p>
      </div>
      <form
        className="grid gap-5 px-6 py-6 sm:px-8"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        noValidate
      >
        {error ? <Alert>{error}</Alert> : null}
        <Field id="displayName" label={s.displayName} hint={s.displayNameHint} error={fieldError(s, problems.displayName, 'displayName')}>
          <Input
            id="displayName"
            value={displayName}
            maxLength={PROFILE_LIMITS.displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            aria-invalid={problems.displayName ? true : undefined}
            autoComplete="off"
          />
        </Field>
        <Field id="bio" label={s.profileBio} hint={s.profileBioHint(PROFILE_LIMITS.bio - bio.length)} error={fieldError(s, problems.bio, 'bio')}>
          <textarea
            id="bio"
            value={bio}
            rows={5}
            maxLength={PROFILE_LIMITS.bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder={s.profileBioPlaceholder}
            aria-invalid={problems.bio ? true : undefined}
            className="w-full min-w-0 resize-y rounded-[18px] border border-input bg-card px-4 py-3 text-[15px] leading-relaxed outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/25"
          />
        </Field>
        <Field id="subject" label={s.profileSubjects} hint={s.profileSubjectsHint(PROFILE_LIMITS.subjects)} error={fieldError(s, problems.subjects, 'subjects')}>
          <div className="grid gap-3">
            {subjects.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {subjects.map((x) => (
                  <li key={x}>
                    <span className="inline-flex items-center gap-1 rounded-button bg-secondary py-1 pl-3 pr-1 text-sm font-semibold text-secondary-foreground">
                      {x}
                      <button
                        type="button"
                        className="rounded-full p-1 hover:bg-primary/10"
                        onClick={() => setSubjects(subjects.filter((y) => y !== x))}
                        aria-label={s.profileRemoveSubject(x)}
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="flex gap-2">
              <Input
                id="subject"
                value={draft}
                maxLength={PROFILE_LIMITS.subject}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onDraftKey}
                placeholder={s.profileSubjectPlaceholder}
                disabled={subjects.length >= PROFILE_LIMITS.subjects}
              />
              <Button type="button" variant="outline" onClick={addSubject} disabled={!draft.trim() || subjects.length >= PROFILE_LIMITS.subjects}>
                <Plus aria-hidden="true" />
                {s.profileAddSubject}
              </Button>
            </div>
          </div>
        </Field>
        <div className="flex flex-col-reverse gap-3 border-t pt-5 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
            {s.cancel}
          </Button>
          <Button type="submit" disabled={busy} data-action="save-profile">
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
            {busy ? s.profileSaving : s.profileSave}
          </Button>
        </div>
      </form>
    </section>
  );
}

function PhotoCard({ s, profile, onChanged }: { s: StudioStrings; profile: StudioProfile; onChanged: (p: StudioProfile) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError(s.photoErrType);
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError(s.photoErrLarge);
      return;
    }
    setPreview(URL.createObjectURL(file));
    setBusy(true);
    const form = new FormData();
    form.append('photo', file);
    const r = await postForm<{ profile: StudioProfile }>('/api/studio/photo', form);
    setBusy(false);
    if (input.current) input.current.value = '';
    if (r.ok) {
      setPreview(null);
      onChanged(r.data.profile);
      return;
    }
    setPreview(null);
    const photo = ((r.detail?.['fields'] ?? {}) as Record<string, string>)['photo'];
    setError(photo === 'type' ? s.photoErrType : photo === 'large' ? s.photoErrLarge : s.err[r.error] ?? s.err['server'] ?? '');
  };

  return (
    <section aria-labelledby="photo-h" className="rounded-card border bg-card p-6 shadow-soft sm:p-8" data-view="profile-photo">
      <h2 id="photo-h" className="text-lg font-extrabold tracking-tight">
        {s.photoTitle}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{s.photoBody}</p>
      <div className="mt-6 flex flex-col items-center gap-5 text-center">
        <div className="relative">
          {preview ? (
            <img src={preview} alt="" className="size-36 rounded-[32px] object-cover opacity-70 shadow-card" />
          ) : (
            <StudioAvatar name={profile.legalName} version={profile.photoUpdatedAt} className="size-36 rounded-[32px] text-5xl shadow-card" />
          )}
          {busy ? (
            <span className="absolute inset-0 flex items-center justify-center rounded-[32px] bg-ink/30">
              <Loader2 className="size-8 animate-spin text-white" aria-hidden="true" />
            </span>
          ) : null}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          id="photo-file"
          onChange={(e) => void pick(e.target.files?.[0])}
        />
        <Button variant={profile.photoUpdatedAt ? 'outline' : 'default'} onClick={() => input.current?.click()} disabled={busy} data-action="upload-photo">
          <Camera aria-hidden="true" />
          {busy ? s.photoUploading : profile.photoUpdatedAt ? s.photoReplace : s.photoAdd}
        </Button>
        <p className="text-[13px] text-muted-foreground">{s.photoHint}</p>
        {error ? <Alert className="w-full text-left">{error}</Alert> : null}
      </div>
    </section>
  );
}
