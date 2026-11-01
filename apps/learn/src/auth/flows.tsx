'use client';

/**
 * Sign-in and sign-up, as the visitor sees them.
 *
 * Sign-in: mobile number -> the code -> back where they were.
 * Sign-up: who is joining, name, number and the one 18+ confirmation -> the
 * code -> /welcome, which points a parent to "Add your child".
 *
 * Only adults sign up (ADR-0020 section 4, as amended): there is no age
 * question and no path for a child. A child is added by a parent after
 * signing up, from the parent's own account.
 *
 * Every state a form can be in is drawn: idle, busy (a spinner in the
 * button, the fields held), offline (said before anything is sent), each
 * refusal in its own words, and a session that has ended.
 */
import { ArrowLeft, ArrowRight, Clock, GraduationCap, MessageSquareText, Users } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Locale, Strings } from '../i18n.ts';
import { stringsFor } from '../i18n.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Alert, CheckboxField, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Appear, Shake, Spinner, StepSwap, useOnline } from '../ui/motion.tsx';
import { CODE_LENGTH, OtpInput } from '../ui/otp-input.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import type { ClientError } from './client.ts';
import { postJson } from './client.ts';
import { GST_STATES } from './gst-states.ts';
import { displayPhone, phoneDigits, toE164 } from './phone.ts';
import { AuthHeading } from './shell.tsx';

// ------------------------------------------------------------------ words

/** One sentence per refusal. `signIn` adds "or create an account" to a wrong code. */
export function errorText(t: Strings, error: ClientError, where: 'signIn' | 'signUp' | 'other' = 'other'): string {
  switch (error) {
    case 'code':
      return where === 'signIn' ? t.errCodeSignIn : t.errCode;
    case 'phone':
      return t.phoneError;
    case 'adult':
      return t.adultError;
    case 'fields':
      return t.errFields;
    case 'busy':
      return t.errBusy;
    case 'expired':
      return t.errExpired;
    case 'offline':
      return t.errOffline;
    case 'conflict':
      return t.errConflict;
    case 'unreachable':
      return t.errUnreachable;
    default:
      return t.errServer;
  }
}

/** "98765 43210" as it is typed: a space after the fifth digit. */
const groupPhone = (digits: string): string => (digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits);

const fieldClass = 'h-12 text-base';

/** By name: the codes' own order puts 10-97 before 01-09 in a JS object. */
const STATE_OPTIONS = Object.entries(GST_STATES).sort((a, b) => a[1].localeCompare(b[1]));

// ------------------------------------------------------------ the pieces

export function PhoneField({ id, t, value, onChange, error, disabled, autoFocus }: {
  id: string;
  t: Strings;
  value: string;
  onChange: (digits: string) => void;
  error?: string | null | undefined;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <Field id={id} label={t.phoneLabel} hint={t.phoneHint} error={error}>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center gap-2.5 pl-4 text-base font-semibold text-foreground/80">
          +91
          <span className="h-5 w-px bg-border" aria-hidden="true" />
        </span>
        <Input
          id={id}
          name="phone"
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          placeholder="98765 43210"
          value={groupPhone(value)}
          onChange={(e) => onChange(phoneDigits(e.target.value))}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : `${id}-hint`}
          className={cn(fieldClass, 'pl-[4.25rem] tracking-wide tabular-nums', error && 'border-destructive/70 focus-visible:border-destructive')}
        />
      </div>
    </Field>
  );
}

/**
 * Sign in / Join free: a pill switch over the form, the side in use filled
 * forest green - the app's Login / Sign up switch (S4-WEB-37). Links, so it
 * works before any script arrives.
 */
function AuthSwitch({ t, at }: { t: Strings; at: 'sign-in' | 'sign-up' }) {
  const side = (href: '/sign-in' | '/sign-up', label: string, on: boolean) => (
    <a
      href={href}
      aria-current={on ? 'page' : undefined}
      className={
        on
          ? 'flex h-11 flex-1 items-center justify-center rounded-full bg-linear-to-r from-hero-from to-hero-to text-[15px] font-bold text-on-hero'
          : 'flex h-11 flex-1 items-center justify-center rounded-full text-[15px] font-bold text-foreground hover:bg-muted'
      }
    >
      {label}
    </a>
  );
  return (
    <nav aria-label={t.signIn} className="mb-7 flex rounded-full border bg-card p-1 shadow-card">
      {side('/sign-in', t.signIn, at === 'sign-in')}
      {side('/sign-up', t.signUp, at === 'sign-up')}
    </nav>
  );
}

function SubmitButton({ busy, busyLabel, children, disabled }: { busy: boolean; busyLabel: string; children: ReactNode; disabled?: boolean }) {
  return (
    // The one call to action, golden as the app's (S4-WEB-37).
    <Button type="submit" variant="cta" size="lg" className="h-12 w-full" disabled={busy || disabled} aria-disabled={busy || undefined}>
      {busy ? (
        <>
          <Spinner className="size-5" />
          {busyLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

/** Seconds left on a countdown, ticking once a second. */
function useCountdown(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

interface CodeSent {
  phone: string;
  expiresInSeconds: number;
  resendInSeconds: number;
}

/**
 * The code step both flows share: six boxes, verify, and "send a new code"
 * once the countdown runs out. A complete code submits itself.
 */
function CodeStep({ t, sent, purpose, verifyLabel, onBack, onVerify, where }: {
  t: Strings;
  sent: CodeSent;
  purpose: 'sign-in' | 'sign-up' | 'teach';
  verifyLabel: string;
  onBack: () => void;
  onVerify: (code: string) => Promise<ClientError | null>;
  where: 'signIn' | 'signUp';
}) {
  const id = useId();
  const online = useOnline();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ClientError | null>(null);
  const [shake, setShake] = useState(0);
  const [resendAt, setResendAt] = useState(() => Date.now() + sent.resendInSeconds * 1000);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const left = useCountdown(resendAt);
  const inFlight = useRef(false);

  const verify = async (value: string) => {
    if (inFlight.current) return;
    if (value.length !== CODE_LENGTH) {
      setError('code');
      setShake((n) => n + 1);
      return;
    }
    if (!online) {
      setError('offline');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setResent(false);
    const failed = await onVerify(value);
    inFlight.current = false;
    if (failed) {
      setBusy(false);
      setError(failed);
      if (failed === 'code') {
        setShake((n) => n + 1);
        setCode('');
      }
    }
    // On success the page navigates away; the button stays busy until it does.
  };

  const resend = async () => {
    if (!online) {
      setError('offline');
      return;
    }
    setResending(true);
    setError(null);
    setResent(false);
    const r = await postJson<CodeSent>('/api/auth/code', { purpose, phone: sent.phone });
    setResending(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setCode('');
    setResent(true);
    setResendAt(Date.now() + r.data.resendInSeconds * 1000);
  };

  const shown = !online ? 'offline' : error;

  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void verify(code);
      }}
    >
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 mb-6 inline-flex items-center gap-1.5 rounded-button px-2 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t.changeNumber}
      </button>
      <div className="mb-6 flex size-14 items-center justify-center rounded-[18px] bg-secondary text-secondary-foreground">
        <MessageSquareText className="size-7" aria-hidden="true" />
      </div>
      <AuthHeading
        title={t.codeTitle}
        body={
          <>
            {t.codeSentTo}{' '}
            <span className="whitespace-nowrap font-semibold text-foreground">{displayPhone(sent.phone)}</span>.
          </>
        }
      />
      <div className="grid gap-2.5">
        <label htmlFor={id} className="text-sm font-semibold">
          {t.codeLabel}
        </label>
        <Shake nonce={shake}>
          <OtpInput
            id={id}
            label={t.codeLabel}
            value={code}
            onChange={(v) => {
              setCode(v);
              if (error === 'code') setError(null);
            }}
            onComplete={(v) => void verify(v)}
            disabled={busy}
            invalid={error === 'code'}
            describedBy={`${id}-msg`}
            autoFocus
          />
        </Shake>
      </div>
      <div id={`${id}-msg`} className="mt-4">
        <Appear show={shown !== null} id={shown ?? 'none'}>
          {shown ? (
            <Alert tone={shown === 'offline' ? 'offline' : 'error'}>
              {errorText(t, shown, where)}
              {shown === 'code' && where === 'signIn' ? (
                <>
                  {' '}
                  <a href="/sign-up" className="font-bold text-primary underline-offset-4 hover:underline">
                    {t.createAccount}
                  </a>
                </>
              ) : null}
            </Alert>
          ) : null}
        </Appear>
        <Appear show={resent && shown === null} id="resent">
          <Alert tone="success">{t.resent}</Alert>
        </Appear>
      </div>
      <div className="mt-5">
        <SubmitButton busy={busy} busyLabel={t.verifying} disabled={!online}>
          {verifyLabel}
          <ArrowRight aria-hidden="true" />
        </SubmitButton>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
        <span className="text-muted-foreground">{t.codeExpiresIn(Math.round(sent.expiresInSeconds / 60))}</span>
        {left > 0 ? (
          <span className="inline-flex items-center gap-1.5 font-medium tabular-nums text-muted-foreground" aria-live="off">
            <Clock className="size-4" aria-hidden="true" />
            {t.resendIn(left)}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => void resend()}
            disabled={resending || busy}
            className="inline-flex items-center gap-1.5 rounded-button font-bold text-primary transition-colors hover:text-deep disabled:opacity-55"
          >
            {resending ? <Spinner className="size-4" /> : null}
            {t.resend}
          </button>
        )}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- sign in

/** Sign-up from sign-in keeps where they were going, and that they came to teach. */
export function signUpHref(next: string, as: 'learner' | 'teacher'): string {
  const q = new URLSearchParams();
  if (as === 'teacher') q.set('as', 'teacher');
  if (next !== '/') q.set('next', next);
  const qs = q.toString();
  return qs ? `/sign-up?${qs}` : '/sign-up';
}

/**
 * `as` is which account the visitor came for. A number that holds both a
 * learner and a teacher account signs in to that one; a number that holds
 * one signs in to it whatever `as` says, and a teacher with nowhere better to
 * go lands in the studio.
 */
export function SignInFlow({ locale, next, expired = false, as = 'learner' }: { locale: Locale; next: string; expired?: boolean; as?: 'learner' | 'teacher' }) {
  const t = stringsFor(locale);
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [digits, setDigits] = useState('');
  const [sent, setSent] = useState<CodeSent | null>(null);

  return (
    <StepSwap step={step}>
      {step === 'phone' || !sent ? (
        <PhoneStep
          t={t}
          purpose="sign-in"
          digits={digits}
          setDigits={setDigits}
          onSent={(s) => {
            setSent(s);
            setStep('code');
          }}
          footer={
            <p className="mt-8 text-center text-sm text-muted-foreground">
              {t.noAccount}{' '}
              <a href={signUpHref(next, as)} className="font-bold text-primary underline-offset-4 hover:underline">
                {t.createAccount}
              </a>
            </p>
          }
          heading={
            <>
              <AuthSwitch t={t} at="sign-in" />
              <AuthHeading title={t.signInTitle} body={t.signInBody} />
            </>
          }
          notice={expired ? <Alert tone="info" title={t.sessionExpiredTitle} className="mb-6">{t.signInToContinue}.</Alert> : null}
        />
      ) : (
        <CodeStep
          t={t}
          sent={sent}
          purpose="sign-in"
          where="signIn"
          verifyLabel={t.verify}
          onBack={() => setStep('phone')}
          onVerify={async (code) => {
            const r = await postJson<{ kind?: string }>('/api/auth/sign-in', { phone: sent.phone, code, as });
            if (!r.ok) return r.error;
            window.location.assign(r.data.kind === 'teacher' && next === '/' ? '/studio' : next);
            return null;
          }}
        />
      )}
    </StepSwap>
  );
}

/** Just the number, for sign-in. */
function PhoneStep({ t, purpose, digits, setDigits, onSent, footer, heading, notice }: {
  t: Strings;
  purpose: 'sign-in';
  digits: string;
  setDigits: (d: string) => void;
  onSent: (s: CodeSent) => void;
  footer: ReactNode;
  heading: ReactNode;
  notice?: ReactNode;
}) {
  const id = useId();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [phoneError, setPhoneError] = useState(false);
  const [error, setError] = useState<ClientError | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const phone = toE164(digits);
    if (!phone) {
      setPhoneError(true);
      return;
    }
    if (!online) {
      setError('offline');
      return;
    }
    setBusy(true);
    setError(null);
    const r = await postJson<CodeSent>('/api/auth/code', { purpose, phone });
    setBusy(false);
    if (!r.ok) {
      if (r.error === 'phone') setPhoneError(true);
      else setError(r.error);
      return;
    }
    onSent(r.data);
  };
  const shown = !online ? 'offline' : error;

  return (
    <form noValidate onSubmit={(e) => void submit(e)}>
      {notice}
      {heading}
      <PhoneField
        id={id}
        t={t}
        value={digits}
        onChange={(d) => {
          setDigits(d);
          setPhoneError(false);
        }}
        error={phoneError ? t.phoneError : null}
        disabled={busy}
        autoFocus
      />
      <Appear show={shown !== null} id={shown ?? 'none'}>
        {shown ? (
          <Alert tone={shown === 'offline' ? 'offline' : 'error'} className="mt-5">
            {errorText(t, shown)}
          </Alert>
        ) : null}
      </Appear>
      <div className="mt-6">
        <SubmitButton busy={busy} busyLabel={t.sendingCode} disabled={!online}>
          {t.sendCode}
          <ArrowRight aria-hidden="true" />
        </SubmitButton>
      </div>
      {footer}
    </form>
  );
}

// ---------------------------------------------------------------- sign up

type Kind = 'learner' | 'teacher';

interface Details {
  kind: Kind;
  fullName: string;
  displayName: string;
  stateCode: string;
  digits: string;
  adult: boolean;
}

type DetailErrors = Partial<Record<'fullName' | 'stateCode' | 'phone' | 'adult', string>>;

function KindChoice({ t, value, onChange }: { t: Strings; value: Kind; onChange: (k: Kind) => void }) {
  const options: { kind: Kind; title: string; body: string; Icon: typeof Users }[] = [
    { kind: 'learner', title: t.whoLearner, body: t.whoLearnerBody, Icon: Users },
    { kind: 'teacher', title: t.whoTeacher, body: t.whoTeacherBody, Icon: GraduationCap },
  ];
  return (
    <fieldset>
      <legend className="mb-2.5 text-sm font-semibold">{t.whoTitle}</legend>
      <div className="grid gap-3">
        {options.map(({ kind, title, body, Icon }) => {
          const checked = value === kind;
          return (
            <label
              key={kind}
              className={cn(
                'relative flex cursor-pointer items-start gap-3 rounded-[20px] border-2 bg-card p-4 transition-[border-color,background-color,box-shadow] hover:border-primary/40 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/30',
                checked ? 'border-primary bg-secondary/50' : 'border-border',
              )}
            >
              <input type="radio" name="kind" value={kind} checked={checked} onChange={() => onChange(kind)} className="sr-only" />
              <span className={cn('flex size-10 flex-none items-center justify-center rounded-[14px] transition-colors', checked ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground/70')}>
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 pr-5">
                <span className="block text-[15px] font-bold leading-snug">{title}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{body}</span>
              </span>
              <span
                aria-hidden="true"
                className={cn('absolute right-3.5 top-3.5 flex size-5 items-center justify-center rounded-full border-2 transition-colors', checked ? 'border-primary bg-primary' : 'border-input')}
              >
                <span className={cn('size-2 rounded-full bg-primary-foreground transition-opacity', checked ? 'opacity-100' : 'opacity-0')} />
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function SignUpFlow({ locale, initialKind = 'learner', next }: { locale: Locale; initialKind?: Kind; next: string }) {
  const t = stringsFor(locale);
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [details, setDetails] = useState<Details>({ kind: initialKind, fullName: '', displayName: '', stateCode: '', digits: '', adult: false });
  const [errors, setErrors] = useState<DetailErrors>({});
  const [sent, setSent] = useState<CodeSent | null>(null);

  const back = (e: DetailErrors) => {
    setErrors(e);
    setStep('details');
  };

  return (
    <StepSwap step={step}>
      {step === 'details' || !sent ? (
        <DetailsStep
          t={t}
          details={details}
          setDetails={setDetails}
          errors={errors}
          setErrors={setErrors}
          next={next}
          onSent={(s) => {
            setSent(s);
            setStep('code');
          }}
        />
      ) : (
        <CodeStep
          t={t}
          sent={sent}
          purpose={details.kind === 'teacher' ? 'teach' : 'sign-up'}
          where="signUp"
          verifyLabel={t.verifyJoin}
          onBack={() => setStep('details')}
          onVerify={async (code) => {
            const r = await postJson<{ created: boolean }>('/api/auth/sign-up', {
              kind: details.kind,
              phone: sent.phone,
              code,
              fullName: details.fullName,
              ...(details.kind === 'teacher' ? { displayName: details.displayName || undefined, stateCode: details.stateCode } : {}),
              adultConfirmed: details.adult,
            });
            if (r.ok) {
              const query = new URLSearchParams();
              if (!r.data.created) query.set('back', '1');
              if (next !== '/') query.set('next', next);
              const qs = query.toString();
              window.location.assign(`/welcome${qs ? `?${qs}` : ''}`);
              return null;
            }
            // The API refused a detail rather than the code: back to the form, with it marked.
            if (r.error === 'adult') back({ adult: t.adultError });
            else if (r.error === 'fields' && r.field === 'stateCode') back({ stateCode: t.stateError });
            else if (r.error === 'fields') back({ fullName: t.nameError });
            else return r.error;
            return null;
          }}
        />
      )}
    </StepSwap>
  );
}

function DetailsStep({ t, details, setDetails, errors, setErrors, onSent, next }: {
  t: Strings;
  details: Details;
  setDetails: (d: Details) => void;
  errors: DetailErrors;
  setErrors: (e: DetailErrors) => void;
  onSent: (s: CodeSent) => void;
  next: string;
}) {
  const base = useId();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ClientError | null>(null);
  const set = <K extends keyof Details>(key: K, value: Details[K]) => {
    setDetails({ ...details, [key]: value });
    const field = key === 'digits' ? 'phone' : key;
    if (field in errors) setErrors({ ...errors, [field]: undefined });
  };
  const teacher = details.kind === 'teacher';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: DetailErrors = {};
    if (!details.fullName.trim()) found.fullName = t.nameError;
    if (teacher && !details.stateCode) found.stateCode = t.stateError;
    const phone = toE164(details.digits);
    if (!phone) found.phone = t.phoneError;
    if (!details.adult) found.adult = t.adultError;
    setErrors(found);
    if (Object.keys(found).length > 0) {
      const first = found.fullName ? `${base}-name` : found.stateCode ? `${base}-state` : found.phone ? `${base}-phone` : `${base}-adult`;
      document.getElementById(first)?.focus();
      return;
    }
    if (!online) {
      setError('offline');
      return;
    }
    setBusy(true);
    setError(null);
    const r = await postJson<CodeSent>('/api/auth/code', { purpose: teacher ? 'teach' : 'sign-up', phone });
    setBusy(false);
    if (!r.ok) {
      if (r.error === 'phone') setErrors({ phone: t.phoneError });
      else setError(r.error);
      return;
    }
    onSent(r.data);
  };
  const shown = !online ? 'offline' : error;

  return (
    <form noValidate onSubmit={(e) => void submit(e)}>
      <AuthSwitch t={t} at="sign-up" />
      <AuthHeading kicker={t.stepOf(1, 2)} title={t.signUpTitle} body={t.signUpBody} />
      <div className="grid gap-6">
        <KindChoice t={t} value={details.kind} onChange={(k) => set('kind', k)} />
        <Field id={`${base}-name`} label={t.nameLabel} hint={teacher ? t.nameTeacherHint : t.nameHint} error={errors.fullName}>
          <Input
            id={`${base}-name`}
            name="name"
            autoComplete="name"
            maxLength={120}
            value={details.fullName}
            onChange={(e) => set('fullName', e.target.value)}
            disabled={busy}
            aria-invalid={errors.fullName ? true : undefined}
            aria-describedby={errors.fullName ? `${base}-name-error` : `${base}-name-hint`}
            className={cn(fieldClass, errors.fullName && 'border-destructive/70')}
          />
        </Field>
        <Appear show={teacher} id="teacher-fields">
          <div className="grid gap-6">
            <Field id={`${base}-display`} label={t.displayNameLabel} hint={t.displayNameHint}>
              <Input
                id={`${base}-display`}
                name="displayName"
                maxLength={120}
                value={details.displayName}
                onChange={(e) => set('displayName', e.target.value)}
                disabled={busy}
                className={fieldClass}
              />
            </Field>
            <Field id={`${base}-state`} label={t.stateLabel} error={errors.stateCode}>
              <Select value={details.stateCode} onValueChange={(v) => set('stateCode', v)} disabled={busy}>
                <SelectTrigger
                  id={`${base}-state`}
                  aria-invalid={errors.stateCode ? true : undefined}
                  className={cn('h-12 w-full text-base font-medium', errors.stateCode && 'border-destructive/70')}
                >
                  <SelectValue placeholder={t.statePlaceholder} />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {STATE_OPTIONS.map(([code, name]) => (
                    <SelectItem key={code} value={code}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
        </Appear>
        <PhoneField
          id={`${base}-phone`}
          t={t}
          value={details.digits}
          onChange={(d) => set('digits', d)}
          error={errors.phone}
          disabled={busy}
        />
        <div className="grid gap-2">
          <CheckboxField
            id={`${base}-adult`}
            name="adultConfirmed"
            checked={details.adult}
            onChange={(v) => set('adult', v)}
            invalid={Boolean(errors.adult)}
            describedBy={errors.adult ? `${base}-adult-error` : undefined}
          >
            {t.adultConfirm}
          </CheckboxField>
          <Appear show={Boolean(errors.adult)} id="adult-error">
            <p id={`${base}-adult-error`} className="px-1 text-[13px] font-medium text-destructive">
              {errors.adult}
            </p>
          </Appear>
        </div>
      </div>
      <Appear show={shown !== null} id={shown ?? 'none'}>
        {shown ? (
          <Alert tone={shown === 'offline' ? 'offline' : 'error'} className="mt-6">
            {errorText(t, shown, 'signUp')}
          </Alert>
        ) : null}
      </Appear>
      <div className="mt-7">
        <SubmitButton busy={busy} busyLabel={t.sendingCode} disabled={!online}>
          {t.continue}
          <ArrowRight aria-hidden="true" />
        </SubmitButton>
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">{t.terms}</p>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        {t.haveAccount}{' '}
        <a href={next === '/' ? '/sign-in' : `/sign-in?next=${encodeURIComponent(next)}`} className="font-bold text-primary underline-offset-4 hover:underline">
          {t.orSignIn}
        </a>
      </p>
    </form>
  );
}

// ---------------------------------------------------------------- sign out

/** Signs out, then goes to `to` - home, or a sign-in for the other account on the same number. */
export function SignOutButton({ label, className, variant = 'ghost', to = '/' }: { label: string; className?: string; variant?: 'ghost' | 'outline' | 'default'; to?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant={variant}
      size="sm"
      className={className}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        // Signed out either way: the route clears the cookies even when the API is down.
        void postJson('/api/auth/sign-out', {}).then(() => window.location.assign(to));
      }}
    >
      {busy ? <Spinner className="size-4" /> : null}
      {label}
    </Button>
  );
}
