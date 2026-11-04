'use client';

/**
 * Sign-in and sign-up for sellers (S4-PUB-27): Google, an email link or a
 * phone code, as apps/learn does it (S4-PUB-26).
 *
 * Every outcome is drawn: a wrong code shakes the boxes, offline says so,
 * Google closed is not an error, an email with no seller account offers
 * sign-up, and sign-up says plainly when the API behind it has no route for
 * it (S4-API-48).
 */
import { Armchair, ArrowLeft, ArrowRight, BookOpen, CheckCircle2, Mail, MailCheck, FlaskConical, Laptop, PencilRuler, SprayCan, Trophy, Shirt, Smartphone, Store } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Alert, CheckboxField, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Appear, Shake, Spinner, StepSwap } from '../ui/motion.tsx';
import { OtpInput } from '../ui/otp-input.tsx';
import type { AuthError, Category, SignInMethods } from './bff.ts';
import { postJson, type ClientError } from './client.ts';
import type { FirebaseFailure } from './firebase.ts';
import { completeEmailLink, continueUrlFor, looksLikeEmail, proveWithGoogle, sendEmailLink, warmFirebase } from './firebase.ts';
import { displayPhone, phoneDigits, toE164 } from './phone.ts';

// ------------------------------------------------------------------ words

export function errorText(error: ClientError | FirebaseFailure): string {
  switch (error) {
    case 'phone':
      return 'Enter a 10-digit Indian mobile number, starting 6, 7, 8 or 9.';
    case 'code':
      return 'That code is not right, or it has expired. Check it, or send a new one.';
    case 'fields':
      return 'Something in the form is missing. Check each field and try again.';
    case 'terms':
      return 'Please accept the seller terms to continue.';
    case 'busy':
      return 'Too many attempts. Wait a few minutes, then try again.';
    case 'expired':
      return 'Your session ended. Sign in again.';
    case 'forbidden':
      return 'This account cannot open the seller portal.';
    case 'conflict':
      return 'A seller account already exists for these details. Sign in instead.';
    case 'offline':
      return 'You are offline. Connect to the internet and try again.';
    case 'unreachable':
    case 'server':
    case 'csrf':
      return 'We could not reach our servers. Try again in a moment.';
    case 'proof':
    case 'failed':
      return 'That sign-in could not be checked. Start again.';
    case 'noAccount':
      return 'There is no seller account for that address yet.';
    case 'firebaseOff':
    case 'unavailable':
      return 'Google and email sign-in are not available right now. Use your mobile number instead.';
    case 'disabled':
      return 'This account has been closed. Write to the seller team if you think that is a mistake.';
    case 'signupClosed':
      return 'Seller sign-up opens soon.';
    case 'blocked':
      return 'Your browser blocked the Google window. Allow pop-ups for this site and try again.';
    case 'invalidEmail':
      return 'Enter an email address like you@business.in.';
    case 'wrongEmail':
      return 'That is not the address the link was sent to.';
    case 'notALink':
      return 'This page needs the sign-in link from your email.';
    case 'needEmail':
      return 'Confirm the email address you asked for the link with.';
    case 'closed':
      return '';
    default:
      return 'Something went wrong. Try again.';
  }
}

const go = (next: string) => window.location.assign(next);

// ------------------------------------------------------------------ parts

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
    </svg>
  );
}

function Divider({ children }: { children: ReactNode }) {
  return (
    <div className="my-6 flex items-center gap-3 text-[12px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      {children}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

function Heading({ title, body }: { title: string; body: ReactNode }) {
  return (
    <div className="mb-8">
      <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.03em] text-ink">{title}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{body}</p>
    </div>
  );
}

function PhoneInput({ id, value, onChange, invalid, disabled }: { id: string; value: string; onChange: (v: string) => void; invalid: boolean; disabled: boolean }) {
  return (
    <div className="flex">
      <span className="inline-flex h-11 items-center rounded-l-control border border-r-0 border-input bg-muted px-3.5 text-[15px] font-semibold text-muted-foreground">+91</span>
      <Input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        placeholder="98765 43210"
        value={value}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(phoneDigits(e.target.value))}
        className="rounded-l-none tabular"
      />
    </div>
  );
}

type Busy = null | 'google' | 'email' | 'phone' | 'code' | 'submit';

/** The three ways in, drawn the same on sign-in and sign-up. `onProof` takes Google's or the email link's result. */
function Ways({
  methods,
  busy,
  setBusy,
  intent,
  next,
  onGoogle,
  onPhoneCode,
  phoneLabel,
  error,
  setError,
  extra,
  onClosed,
}: {
  methods: SignInMethods;
  busy: Busy;
  setBusy: (b: Busy) => void;
  intent: 'sign-in' | 'sign-up';
  next: string;
  onGoogle: (idToken: string, name: string) => Promise<void>;
  onPhoneCode: (phone: string, code: string) => Promise<ClientError | null>;
  phoneLabel: string;
  error: string | null;
  setError: (e: string | null) => void;
  extra?: ReactNode;
  /** Sign-up's own code route answered that sign-up is not open (S4-API-48). */
  onClosed?: () => void;
}) {
  const [mode, setMode] = useState<'choose' | 'email' | 'emailSent' | 'phone' | 'code'>('choose');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [codeValue, setCode] = useState('');
  const [shake, setShake] = useState(0);
  const [resendIn, setResendIn] = useState(0);
  const [e164, setE164] = useState('');

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const google = async () => {
    setError(null);
    setBusy('google');
    const r = await proveWithGoogle();
    if (!r.ok) {
      setBusy(null);
      setError(errorText(r.reason) || null);
      return;
    }
    await onGoogle(r.proof.idToken, r.proof.name);
  };

  const sendLink = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!looksLikeEmail(email)) {
      setError(errorText('invalidEmail'));
      return;
    }
    setBusy('email');
    const r = await sendEmailLink(email, continueUrlFor(window.location.origin, intent, next));
    setBusy(null);
    if (!r.ok) setError(errorText(r.reason));
    else setMode('emailSent');
  };

  const sendCode = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    const full = toE164(phone);
    if (!full) {
      setError(errorText('phone'));
      return;
    }
    setBusy('phone');
    const r = await postJson<{ phone: string; resendInSeconds: number }>('/api/auth/code', { phone: full, purpose: intent });
    setBusy(null);
    if (!r.ok) {
      if (r.error === 'signupClosed' && onClosed) return onClosed();
      setError(errorText(r.error));
      return;
    }
    setE164(full);
    setCode('');
    setResendIn(r.data.resendInSeconds ?? 30);
    setMode('code');
  };

  const verify = async (value = codeValue) => {
    if (value.length !== 6) return;
    setError(null);
    setBusy('code');
    const problem = await onPhoneCode(e164, value);
    if (problem) {
      setBusy(null);
      setError(errorText(problem));
      if (problem === 'code') setShake((n) => n + 1);
    }
  };

  return (
    <StepSwap step={mode}>
      {mode === 'choose' ? (
        <div>
          {extra}
          <div className="grid gap-3">
            {methods.google ? (
              <Button type="button" variant="outline" size="lg" className="w-full" onPointerEnter={warmFirebase} onFocus={warmFirebase} onClick={() => void google()} disabled={busy !== null}>
                {busy === 'google' ? <Spinner /> : <GoogleGlyph />}
                Continue with Google
              </Button>
            ) : null}
            {methods.emailLink ? (
              <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => setMode('email')} disabled={busy !== null}>
                <Mail aria-hidden="true" />
                Continue with email
              </Button>
            ) : null}
          </div>
          {methods.google || methods.emailLink ? <Divider>or your mobile</Divider> : null}
          <form onSubmit={(e) => void sendCode(e)} className="grid gap-4" noValidate>
            <Field id="phone" label={phoneLabel} hint="We send a 6-digit code by SMS. Standard rates apply.">
              <PhoneInput id="phone" value={phone} onChange={setPhone} invalid={false} disabled={busy !== null} />
            </Field>
            <Button type="submit" size="lg" className="w-full" disabled={busy !== null || phone.length !== 10}>
              {busy === 'phone' ? <Spinner /> : <Smartphone aria-hidden="true" />}
              Send code
            </Button>
          </form>
        </div>
      ) : mode === 'email' ? (
        <form onSubmit={(e) => void sendLink(e)} className="grid gap-4" noValidate>
          <Field id="email" label="Work email" hint="We email you a link. Open it on this device to finish.">
            <Input id="email" type="email" autoComplete="email" placeholder="you@business.in" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Button type="submit" size="lg" className="w-full" disabled={busy !== null}>
            {busy === 'email' ? <Spinner /> : <Mail aria-hidden="true" />}
            Email me a link
          </Button>
          <Button type="button" variant="ghost" onClick={() => setMode('choose')}>
            <ArrowLeft aria-hidden="true" /> Other ways
          </Button>
        </form>
      ) : mode === 'emailSent' ? (
        <div className="rounded-card border bg-card p-6 text-center shadow-soft">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-highlight text-highlight-foreground">
            <MailCheck className="size-6" aria-hidden="true" />
          </span>
          <p className="mt-4 text-lg font-semibold text-ink">Check your inbox</p>
          <p className="mt-1 text-[15px] text-muted-foreground">
            We sent a sign-in link to <span className="font-semibold text-ink">{email}</span>. It works once, for an hour.
          </p>
          <Button type="button" variant="ghost" className="mt-4" onClick={() => setMode('email')}>
            Use a different address
          </Button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
          className="grid gap-5"
          noValidate
        >
          <p className="text-[15px] text-muted-foreground">
            Enter the code we sent to <span className="font-semibold text-ink tabular">{displayPhone(e164)}</span>.
          </p>
          <Shake nonce={shake}>
            <OtpInput id="code" label="Six-digit code" value={codeValue} onChange={setCode} onComplete={(v) => void verify(v)} autoFocus invalid={shake > 0 && error !== null} disabled={busy === 'code'} />
          </Shake>
          <Button type="submit" size="lg" className="w-full" disabled={busy !== null || codeValue.length !== 6}>
            {busy === 'code' ? <Spinner /> : <CheckCircle2 aria-hidden="true" />}
            Verify and continue
          </Button>
          <div className="flex items-center justify-between text-[14px]">
            <button type="button" className="font-medium text-muted-foreground hover:text-ink" onClick={() => setMode('choose')}>
              Change number
            </button>
            <button type="button" className="font-semibold text-primary disabled:text-muted-foreground" disabled={resendIn > 0 || busy !== null} onClick={() => void sendCode()}>
              {resendIn > 0 ? `Send again in ${resendIn}s` : 'Send a new code'}
            </button>
          </div>
        </form>
      )}
    </StepSwap>
  );
}

// ---------------------------------------------------------------- sign in

export function SignInFlow({ methods, next, expired }: { methods: SignInMethods; next: string; expired: boolean }) {
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [noAccount, setNoAccount] = useState(false);

  const onGoogle = async (idToken: string) => {
    const r = await postJson('/api/auth/firebase', { idToken });
    if (r.ok) return go(next);
    setBusy(null);
    setNoAccount(r.error === 'noAccount');
    setError(errorText(r.error));
  };
  const onPhoneCode = async (phone: string, code: string): Promise<ClientError | null> => {
    const r = await postJson('/api/auth/sign-in', { phone, code });
    if (r.ok) {
      go(next);
      return null;
    }
    return r.error;
  };

  return (
    <div data-view="sign-in">
      <Heading title="Sign in to your seller account" body="Orders, catalogue and payouts - all in one place." />
      {expired ? (
        <Alert tone="info" className="mb-6" title="Your session ended">
          For your security we signed you out. Sign in again to carry on.
        </Alert>
      ) : null}
      <Appear show={error !== null} id="err">
        <Alert
          className="mb-6"
          action={
            noAccount ? (
              <a href="/sign-up" className="font-semibold text-primary underline-offset-4 hover:underline">
                Create a seller account
              </a>
            ) : null
          }
        >
          {error}
        </Alert>
      </Appear>
      <Ways methods={methods} busy={busy} setBusy={setBusy} intent="sign-in" next={next} onGoogle={onGoogle} onPhoneCode={onPhoneCode} phoneLabel="Mobile number" error={error} setError={setError} />
      <p className="mt-8 text-center text-[14px] text-muted-foreground">
        New to selling here?{' '}
        <a href="/sign-up" className="font-semibold text-primary hover:underline">
          Create a seller account
        </a>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- sign up

export interface SignUpDetails {
  businessName: string;
  fullName: string;
  categories: Category[];
}

const DRAFT_KEY = 'vendor.signUpDraft';

const CATEGORY_CHOICES: { value: Category; label: string; Icon: typeof Shirt }[] = [
  { value: 'uniforms', label: 'Uniforms', Icon: Shirt },
  { value: 'books', label: 'Books', Icon: BookOpen },
  { value: 'stationery', label: 'Stationery', Icon: PencilRuler },
  { value: 'lab_science', label: 'Lab and science', Icon: FlaskConical },
  { value: 'sports', label: 'Sports', Icon: Trophy },
  { value: 'furniture', label: 'Furniture', Icon: Armchair },
  { value: 'tech', label: 'Tech', Icon: Laptop },
  { value: 'housekeeping', label: 'Housekeeping', Icon: SprayCan },
];

/** Sign-up has not opened: said plainly, with the way that does work today. */
export function SignUpClosed({ onBack }: { onBack?: () => void }) {
  return (
    <div data-state="signup-closed" className="overflow-hidden rounded-card border bg-card shadow-card">
      <div className="band px-6 py-7 text-white">
        <span className="grid size-12 place-items-center rounded-[14px] bg-white/10">
          <Store className="size-6 text-cta" aria-hidden="true" />
        </span>
        <p className="mt-4 text-[20px] font-semibold tracking-[-0.02em]">Seller sign-up opens soon</p>
        <p className="mt-1 text-[14px] text-white/70">Self sign-up for sellers is not open yet. Nothing you entered was lost.</p>
      </div>
      <div className="grid gap-4 p-6">
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          Until it opens, the seller team sets accounts up by hand. If they have already set yours up, sign in with the mobile number or
          email they registered.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <a href="/sign-in">Sign in instead</a>
          </Button>
          {onBack ? (
            <Button variant="ghost" onClick={onBack}>
              <ArrowLeft aria-hidden="true" /> Back to the form
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function SignUpFlow({ methods, next }: { methods: SignInMethods; next: string }) {
  const [step, setStep] = useState<'business' | 'verify' | 'closed'>('business');
  const [d, setD] = useState<SignUpDetails>({ businessName: '', fullName: '', categories: [] });
  const [terms, setTerms] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);

  const problems = {
    businessName: d.businessName.trim() ? null : 'Enter your business name, as customers know it.',
    fullName: d.fullName.trim() ? null : 'Enter your own name.',
    categories: d.categories.length ? null : 'Choose at least one.',
    terms: terms ? null : 'Please accept the seller terms.',
  };
  const valid = Object.values(problems).every((p) => p === null);

  useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch {
      // A private window: the email link then asks again.
    }
  }, [d]);

  const finish = async (body: Record<string, unknown>): Promise<ClientError | null> => {
    const r = await postJson('/api/auth/sign-up', { ...d, acceptTerms: true, ...body });
    if (r.ok) {
      go('/kyc');
      return null;
    }
    if (r.error === 'signupClosed') {
      setBusy(null);
      setStep('closed');
      return null;
    }
    return r.error;
  };

  const onGoogle = async (idToken: string) => {
    const problem = await finish({ idToken });
    if (problem) {
      setBusy(null);
      setError(errorText(problem));
    }
  };

  if (step === 'closed') return <SignUpClosed onBack={() => setStep('business')} />;

  return (
    <div data-view="sign-up">
      <Heading
        title={step === 'business' ? 'Start selling to schools' : 'Verify it is you'}
        body={
          step === 'business' ? (
            'Free to join. You will add your GSTIN, PAN and bank on the next screen.'
          ) : (
            <>
              Creating <span className="font-semibold text-ink">{d.businessName}</span>. Choose how you will sign in.
            </>
          )
        }
      />
      <ol className="mb-8 flex items-center gap-2 text-[13px] font-semibold" aria-label="Sign-up steps">
        {['Your business', 'Verify', 'KYC'].map((label, i) => {
          const at = step === 'business' ? 0 : 1;
          return (
            <li key={label} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  'grid size-6 flex-none place-items-center rounded-full text-[12px]',
                  i < at ? 'bg-primary text-white' : i === at ? 'bg-ink text-white' : 'bg-muted text-muted-foreground',
                )}
                aria-current={i === at ? 'step' : undefined}
              >
                {i < at ? <CheckCircle2 className="size-3.5" aria-hidden="true" /> : i + 1}
              </span>
              <span className={i === at ? 'text-ink' : 'text-muted-foreground'}>{label}</span>
              {i < 2 ? <span className="h-px flex-1 bg-border" /> : null}
            </li>
          );
        })}
      </ol>
      <Appear show={error !== null} id="err">
        <Alert className="mb-6">{error}</Alert>
      </Appear>
      <StepSwap step={step}>
        {step === 'business' ? (
          <form
            className="grid gap-5"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              setTried(true);
              if (valid) {
                setError(null);
                setStep('verify');
              }
            }}
          >
            <Field id="businessName" label="Business name" hint="As schools and parents will see it." error={tried ? problems.businessName : null}>
              <Input id="businessName" autoComplete="organization" placeholder="Sri Lakshmi Uniforms" value={d.businessName} onChange={(e) => setD({ ...d, businessName: e.target.value })} aria-invalid={(tried && !!problems.businessName) || undefined} />
            </Field>
            <Field id="fullName" label="Your name" error={tried ? problems.fullName : null}>
              <Input id="fullName" autoComplete="name" placeholder="Ramesh Iyer" value={d.fullName} onChange={(e) => setD({ ...d, fullName: e.target.value })} aria-invalid={(tried && !!problems.fullName) || undefined} />
            </Field>
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-semibold">What do you sell?</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {CATEGORY_CHOICES.map(({ value, label, Icon }) => {
                  const on = d.categories.includes(value);
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setD({ ...d, categories: on ? d.categories.filter((c) => c !== value) : [...d.categories, value] })}
                      className={cn(
                        'flex flex-col items-center gap-2 rounded-[14px] border bg-card px-2 py-4 text-[14px] font-semibold transition-colors hover:border-primary/40',
                        on && 'border-primary bg-accent text-accent-foreground ring-1 ring-primary',
                      )}
                    >
                      <Icon className={cn('size-5', on ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
                      {label}
                    </button>
                  );
                })}
              </div>
              {tried && problems.categories ? <p className="text-[13px] font-medium text-destructive">{problems.categories}</p> : null}
            </fieldset>
            <CheckboxField id="terms" checked={terms} onChange={setTerms} invalid={tried && !terms}>
              I accept the seller terms, and confirm I can sign for this business.
            </CheckboxField>
            <Button type="submit" size="lg" className="w-full">
              Continue <ArrowRight aria-hidden="true" />
            </Button>
          </form>
        ) : (
          <div>
            <Ways
              methods={methods}
              busy={busy}
              setBusy={setBusy}
              intent="sign-up"
              next={next}
              onGoogle={onGoogle}
              onPhoneCode={(phone, code) => finish({ phone, code })}
              phoneLabel="Your mobile number"
              error={error}
              setError={setError}
              onClosed={() => setStep('closed')}
            />
            <Button type="button" variant="ghost" className="mt-4 w-full" onClick={() => setStep('business')}>
              <ArrowLeft aria-hidden="true" /> Edit business details
            </Button>
          </div>
        )}
      </StepSwap>
      <p className="mt-8 text-center text-[14px] text-muted-foreground">
        Already selling here?{' '}
        <a href="/sign-in" className="font-semibold text-primary hover:underline">
          Sign in
        </a>
      </p>
    </div>
  );
}

// ------------------------------------------------------------- email link

/** Where the emailed link lands: finish the proof, then sign in or sign up with it. */
export function EmailLinkFlow({ intent, next }: { intent: 'sign-in' | 'sign-up'; next: string }) {
  const [state, setState] = useState<'working' | 'needEmail' | 'closed' | { error: string; noAccount: boolean }>('working');
  const [email, setEmail] = useState('');
  const started = useRef(false);

  const run = async (address?: string) => {
    setState('working');
    const proof = await completeEmailLink(window.location.href, address);
    if (!proof.ok) {
      if (proof.reason === 'needEmail') setState('needEmail');
      else setState({ error: errorText(proof.reason), noAccount: false });
      return;
    }
    if (intent === 'sign-up') {
      let draft: Partial<SignUpDetails> = {};
      try {
        draft = JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? '{}') as Partial<SignUpDetails>;
      } catch {
        // Asked for again below.
      }
      const r = await postJson('/api/auth/sign-up', { ...draft, acceptTerms: true, idToken: proof.proof.idToken });
      if (r.ok) return go('/kyc');
      if (r.error === 'signupClosed') return setState('closed');
      return setState({ error: errorText(r.error), noAccount: false });
    }
    const r = await postJson('/api/auth/firebase', { idToken: proof.proof.idToken });
    if (r.ok) return go(next);
    setState({ error: errorText(r.error), noAccount: r.error === 'noAccount' });
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state === 'closed') return <SignUpClosed />;
  return (
    <div data-view="email-link">
      <Heading title={state === 'needEmail' ? 'Confirm your email' : 'Signing you in'} body="Finishing the link you opened from your inbox." />
      {state === 'working' ? (
        <div className="flex items-center gap-3 rounded-card border bg-card p-6 shadow-soft" role="status">
          <Spinner className="text-primary" /> <span className="text-[15px] font-medium">Checking your link...</span>
        </div>
      ) : state === 'needEmail' ? (
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(email);
          }}
        >
          <Field id="email" label="Email address" hint="The link was opened on a different device or browser, so we need the address once more.">
            <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Button type="submit" size="lg">
            Continue
          </Button>
        </form>
      ) : (
        <Alert
          action={
            <a href={state.noAccount ? '/sign-up' : '/sign-in'} className="font-semibold text-primary hover:underline">
              {state.noAccount ? 'Create a seller account' : 'Back to sign in'}
            </a>
          }
        >
          {state.error}
        </Alert>
      )}
    </div>
  );
}

// --------------------------------------------------------------- sign out

export function SignOutButton({ className, children }: { className?: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await postJson('/api/auth/sign-out', {});
        window.location.assign('/sign-in');
      }}
    >
      {children}
    </button>
  );
}

export type { AuthError };
