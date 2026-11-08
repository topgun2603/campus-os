'use client';

/**
 * Signing in, which is also signing up: Google, an email and password, or a
 * code to an Indian mobile (S4-PUB-26; the password replaced the email link in
 * S4-PUB-37, as the owner asked). The first time any of
 * them proves someone, the API makes their candidate account; a teacher who
 * already teaches on the LMS is the same person here.
 *
 * Every state is drawn: the Google window closed or blocked, a wrong password,
 * an address still to confirm, a reset sent, the code sent and resent, a wrong code, no network, the API down, and
 * Google or email switched off on the server.
 *
 * Only adults sign up (ADR-0020): one box, "I am 18 or older.", must be ticked
 * before any way in goes ahead, and the answer travels with the proof.
 */
import { ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound, MailCheck, Smartphone } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../ui/button.tsx';
import { Checkbox } from '../ui/checkbox.tsx';
import { Input } from '../ui/input.tsx';
import { Appear, Shake, Spinner, StepSwap, useOnline } from '../ui/motion.tsx';
import { OtpInput } from '../ui/otp-input.tsx';
import type { ClientError } from './client.ts';
import { postJson } from './client.ts';
import type { FirebaseFailure } from './firebase.ts';
import { PASSWORD_MIN, continueUrlFor, createWithPassword, looksLikeEmail, proveWithGoogle, proveWithPassword, sendPasswordReset, warmFirebase } from './firebase.ts';
import { displayPhone, phoneDigits, toE164 } from './phone.ts';

export interface Methods {
  google: boolean;
  password: boolean;
}

export function GoogleMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={className}>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** A refusal or a Firebase failure, in the page's words. */
export function errorText(error: ClientError | FirebaseFailure): string {
  switch (error) {
    case 'offline':
      return 'You are offline. Check your connection and try again.';
    case 'fields':
      return 'Something in that was not accepted. Tick the 18+ box, check what you typed and try again.';
    case 'phone':
      return 'Enter a 10-digit Indian mobile number.';
    case 'code':
      return 'That code is not right, or it has expired. Check the SMS, or send a new one.';
    case 'busy':
      return 'Too many tries. Wait a minute, then try again.';
    case 'closed':
      return 'The Google window closed before you chose an account.';
    case 'blocked':
      return 'Your browser blocked the Google window. Allow pop-ups for this site and try again.';
    case 'unavailable':
    case 'firebaseOff':
      return 'Google and email sign-in are not switched on here yet. Your mobile number works.';
    case 'invalidEmail':
      return 'That does not look like an email address.';
    case 'wrongPassword':
      return 'That email and password do not match. Check them, or reset the password.';
    case 'weakPassword':
      return `Use at least ${PASSWORD_MIN} characters for your password.`;
    case 'emailTaken':
      return 'An account already uses this email. Sign in instead, or continue with Google if that is how you made it.';
    case 'unverified':
      return 'Confirm your email first. We have sent the link again: open it, then sign in.';
    case 'proof':
      return 'We could not confirm that sign-in. Start again.';
    case 'disabled':
      return 'This account has been closed. Write to support if that is a mistake.';
    case 'unreachable':
      return 'We could not reach our servers. Try again in a moment.';
    default:
      return 'Something went wrong on our side. Try again in a moment.';
  }
}

/** The one 18+ confirmation, with its words fixed: only adults sign up. */
export const ADULT_LABEL = 'I am 18 or older.';
const ADULT_ERROR = 'Only adults can sign up. Tick the box to confirm you are 18 or older.';

function AdultBox({ id, checked, onChange, invalid }: { id: string; checked: boolean; onChange: (v: boolean) => void; invalid: boolean }) {
  const errorId = `${id}-error`;
  return (
    <div>
      <div className="flex items-center gap-3">
        <Checkbox
          id={id}
          name="adultConfirmed"
          checked={checked}
          onCheckedChange={(v) => onChange(v === true)}
          required
          aria-required="true"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
        />
        <label htmlFor={id} className="cursor-pointer text-[15px] font-semibold">
          {ADULT_LABEL}
        </label>
      </div>
      <Appear show={invalid} id={errorId}>
        <p className="mt-2 text-[13px] font-medium text-destructive">{ADULT_ERROR}</p>
      </Appear>
    </div>
  );
}

function Problem({ text, id }: { text: string | null; id?: string }) {
  return (
    <Appear show={text !== null} {...(id ? { id } : {})}>
      <p role="alert" className="mt-3 rounded-control bg-highlight px-4 py-3 text-sm font-medium text-highlight-foreground">
        {text}
      </p>
    </Appear>
  );
}

function Heading({ kicker, title, body }: { kicker?: string; title: ReactNode; body?: ReactNode }) {
  return (
    <div className="mb-7">
      {kicker ? <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">{kicker}</p> : null}
      <h1 className="display mt-2 text-[34px] font-semibold leading-[1.05] text-foreground sm:text-[40px]">{title}</h1>
      {body ? <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{body}</p> : null}
    </div>
  );
}

const way = 'h-12 w-full justify-center gap-3 border-border bg-card text-[15px] font-bold text-foreground shadow-[0_1px_2px_rgba(16,24,40,0.05)] hover:border-primary/40 hover:bg-card';

type Step =
  | { kind: 'choose' }
  | { kind: 'password'; mode: 'signIn' | 'create' }
  | { kind: 'verify'; email: string }
  | { kind: 'reset'; email: string }
  | { kind: 'code'; phone: string; resendAt: number }
  | { kind: 'done' };

/** Where a proof goes: this site's server, then on to `next`. */
async function finish(path: string, body: unknown, next: string): Promise<string | null> {
  const outcome = await postJson<{ signedIn: boolean }>(path, body);
  if (outcome.ok) {
    window.location.assign(next);
    return null;
  }
  return errorText(outcome.error);
}

export function SignInFlow({ next, methods, expired = false }: { next: string; methods: Methods; expired?: boolean }) {
  const [step, setStep] = useState<Step>({ kind: 'choose' });
  const [problem, setProblem] = useState<string | null>(expired ? 'Your session ended. Sign in again to carry on.' : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [digits, setDigits] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [shake, setShake] = useState(0);
  const [adult, setAdult] = useState(false);
  const [adultMissing, setAdultMissing] = useState(false);
  const online = useOnline();
  const adultId = useId();
  const phoneId = useId();
  const emailId = useId();
  const passwordId = useId();
  const anyWay = methods.google || methods.password;

  useEffect(() => {
    if (anyWay) warmFirebase();
  }, [anyWay]);

  /** Whether the 18+ box is ticked; if not, say so and put the focus on it. */
  const confirmed = (): boolean => {
    if (adult) return true;
    setAdultMissing(true);
    document.getElementById(adultId)?.focus();
    return false;
  };

  const google = async () => {
    setProblem(null);
    if (!confirmed()) return;
    setBusy('google');
    const proof = await proveWithGoogle();
    if (!proof.ok) {
      setProblem(errorText(proof.reason));
      setBusy(null);
      return;
    }
    setProblem(await finish('/api/auth/firebase', { idToken: proof.proof.idToken, adultConfirmed: true }, next));
    setBusy(null);
  };

  const back = () => continueUrlFor(window.location.origin, next);

  const withPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (step.kind !== 'password') return;
    setProblem(null);
    if (!looksLikeEmail(email)) {
      setProblem(errorText('invalidEmail'));
      return;
    }
    if (!confirmed()) return;
    setBusy('password');
    if (step.mode === 'create') {
      const made = await createWithPassword(email, password, back());
      setBusy(null);
      if (!made.ok) setProblem(errorText(made.reason));
      else {
        setPassword('');
        setStep({ kind: 'verify', email: email.trim() });
      }
      return;
    }
    const proof = await proveWithPassword(email, password, back());
    if (!proof.ok) {
      setBusy(null);
      if (proof.reason === 'unverified') setStep({ kind: 'verify', email: email.trim() });
      else setProblem(errorText(proof.reason));
      return;
    }
    setProblem(await finish('/api/auth/firebase', { idToken: proof.proof.idToken, adultConfirmed: true }, next));
    setBusy(null);
  };

  const forgot = async () => {
    setProblem(null);
    if (!looksLikeEmail(email)) {
      setProblem('Type your email above first, then ask for the reset link.');
      document.getElementById(emailId)?.focus();
      return;
    }
    setBusy('reset');
    const sent = await sendPasswordReset(email, back());
    setBusy(null);
    if (!sent.ok) setProblem(errorText(sent.reason));
    else setStep({ kind: 'reset', email: email.trim() });
  };

  const sendCode = async (e?: FormEvent) => {
    e?.preventDefault();
    setProblem(null);
    if (!confirmed()) return;
    const phone = toE164(digits);
    if (!phone) {
      setProblem(errorText('phone'));
      setShake((n) => n + 1);
      return;
    }
    setBusy('phone');
    const outcome = await postJson<{ resendInSeconds: number }>('/api/auth/code', { phone });
    setBusy(null);
    if (!outcome.ok) {
      setProblem(errorText(outcome.error));
      return;
    }
    setCode('');
    setStep({ kind: 'code', phone, resendAt: Date.now() + (outcome.data.resendInSeconds ?? 30) * 1000 });
  };

  const verify = async (value: string) => {
    if (step.kind !== 'code') return;
    setProblem(null);
    setBusy('verify');
    const text = await finish('/api/auth/sign-in', { phone: step.phone, code: value, adultConfirmed: adult }, next);
    setBusy(null);
    if (text) {
      setProblem(text);
      setShake((n) => n + 1);
    }
  };

  return (
    <div>
      {!online ? (
        <p role="status" className="mb-5 rounded-control bg-highlight px-4 py-3 text-sm font-semibold text-highlight-foreground">
          You are offline. Signing in needs a connection.
        </p>
      ) : null}
      <StepSwap step={step.kind}>
        {step.kind === 'choose' ? (
          <div>
            <Heading
              kicker="Sign in or create your profile"
              title={
                <>
                  Your next staffroom <em className="text-primary">starts here.</em>
                </>
              }
              body="One profile for every school on the network. New here? Signing in creates it – no forms to fill first."
            />
            <div className="mb-6 rounded-card border bg-card p-4">
              <AdultBox
                id={adultId}
                checked={adult}
                onChange={(v) => {
                  setAdult(v);
                  if (v) setAdultMissing(false);
                }}
                invalid={adultMissing && !adult}
              />
            </div>
            {anyWay ? (
              <div className="space-y-3">
                {methods.google ? (
                  <Button type="button" variant="outline" className={way} disabled={busy !== null || !online} onClick={() => void google()}>
                    {busy === 'google' ? <Spinner className="size-5" /> : <GoogleMark className="size-5" />}
                    Continue with Google
                  </Button>
                ) : null}
                {methods.password ? (
                  <Button
                    type="button"
                    variant="outline"
                    className={way}
                    disabled={busy !== null || !online}
                    onClick={() => {
                      setProblem(null);
                      setStep({ kind: 'password', mode: 'signIn' });
                    }}
                  >
                    <KeyRound className="size-5 text-primary" aria-hidden="true" /> Continue with email and password
                  </Button>
                ) : null}
              </div>
            ) : (
              <p className="rounded-control bg-muted px-4 py-3 text-sm text-muted-foreground">Google and email are not switched on here yet. Your mobile number works.</p>
            )}
            <div className="my-6 flex items-center gap-3 text-[13px] font-semibold text-muted-foreground" role="separator" aria-label="or use your mobile">
              <span className="h-px flex-1 bg-border" />
              or use your mobile
              <span className="h-px flex-1 bg-border" />
            </div>
            <form onSubmit={(e) => void sendCode(e)} noValidate>
              <label htmlFor={phoneId} className="mb-2 block text-sm font-semibold">
                Mobile number
              </label>
              <Shake nonce={shake}>
                <div className="flex h-12 items-center rounded-button border border-input bg-card pl-4 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-ring/25">
                  <span className="flex items-center gap-2 border-r pr-3 text-[15px] font-semibold text-muted-foreground">
                    <Smartphone className="size-4" aria-hidden="true" /> +91
                  </span>
                  <input
                    id={phoneId}
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="98765 43210"
                    value={digits}
                    onChange={(e) => setDigits(phoneDigits(e.target.value))}
                    className="h-full min-w-0 flex-1 bg-transparent px-3 text-[15px] tracking-wide outline-none placeholder:text-muted-foreground"
                    aria-invalid={problem === errorText('phone') || undefined}
                  />
                </div>
              </Shake>
              <Button type="submit" variant="cta" size="lg" className="mt-4 w-full" disabled={busy !== null || !online}>
                {busy === 'phone' ? <Spinner className="size-5" /> : null}
                Send me a code <ArrowRight aria-hidden="true" />
              </Button>
            </form>
            <Problem text={problem} />
          </div>
        ) : step.kind === 'password' ? (
          <form onSubmit={(e) => void withPassword(e)} noValidate data-step="password">
            <BackLink onClick={() => setStep({ kind: 'choose' })} />
            <Heading
              title={step.mode === 'create' ? 'Create your account' : 'Sign in with your email'}
              body={
                step.mode === 'create'
                  ? 'We will send a link to confirm the address. Open it, then sign in with this password.'
                  : 'The email and password you made here.'
              }
            />
            <div className="mb-5 rounded-card border bg-card p-4">
              <AdultBox
                id={adultId}
                checked={adult}
                onChange={(v) => {
                  setAdult(v);
                  if (v) setAdultMissing(false);
                }}
                invalid={adultMissing && !adult}
              />
            </div>
            <label htmlFor={emailId} className="mb-2 block text-sm font-semibold">
              Email address
            </label>
            <Input id={emailId} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.in" className="h-12" autoFocus />
            <label htmlFor={passwordId} className="mb-2 mt-4 block text-sm font-semibold">
              Password
            </label>
            <div className="relative">
              <Input
                id={passwordId}
                type={showPassword ? 'text' : 'password'}
                autoComplete={step.mode === 'create' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-12 pr-12"
                aria-describedby={step.mode === 'create' ? `${passwordId}-hint` : undefined}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-button text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
              </button>
            </div>
            {step.mode === 'create' ? (
              <p id={`${passwordId}-hint`} className="mt-2 text-[13px] text-muted-foreground">
                At least {PASSWORD_MIN} characters.
              </p>
            ) : (
              <button type="button" className="mt-2 text-sm font-semibold text-primary hover:underline" disabled={busy !== null} onClick={() => void forgot()}>
                {busy === 'reset' ? 'Sending…' : 'Forgot your password?'}
              </button>
            )}
            <Button type="submit" variant="cta" size="lg" className="mt-5 w-full" disabled={busy !== null || !online}>
              {busy === 'password' ? <Spinner className="size-5" /> : null}
              {step.mode === 'create' ? 'Create account' : 'Sign in'}
            </Button>
            <p className="mt-4 text-center text-sm text-muted-foreground">
              {step.mode === 'create' ? 'Already have an account?' : 'New here?'}{' '}
              <button
                type="button"
                className="font-semibold text-primary hover:underline"
                onClick={() => {
                  setProblem(null);
                  setStep({ kind: 'password', mode: step.mode === 'create' ? 'signIn' : 'create' });
                }}
              >
                {step.mode === 'create' ? 'Sign in' : 'Create an account'}
              </button>
            </p>
            <Problem text={problem} />
          </form>
        ) : step.kind === 'verify' || step.kind === 'reset' ? (
          <div data-step={step.kind}>
            <span className="grid size-16 place-items-center rounded-[22px] bg-accent text-accent-foreground">
              <MailCheck className="size-8" aria-hidden="true" />
            </span>
            <Heading
              title={step.kind === 'verify' ? 'Confirm your email' : 'Check your inbox'}
              body={
                step.kind === 'verify' ? (
                  <>
                    We sent a link to <strong className="text-foreground">{step.email}</strong>. Open it to confirm the address, then sign in with your password.
                  </>
                ) : (
                  <>
                    If <strong className="text-foreground">{step.email}</strong> has an account, a link to choose a new password is on its way.
                  </>
                )
              }
            />
            <Button type="button" variant="cta" size="lg" className="mt-2 w-full" onClick={() => setStep({ kind: 'password', mode: 'signIn' })}>
              Sign in <ArrowRight aria-hidden="true" />
            </Button>
            <p className="mt-4 text-center text-sm text-muted-foreground">Nothing arrived? Look in spam, or wait a minute and sign in again for a new link.</p>
            <Problem text={problem} />
          </div>
        ) : step.kind === 'code' ? (
          <div>
            <BackLink onClick={() => setStep({ kind: 'choose' })} />
            <Heading title="Enter the code" body={<>We sent six digits to <strong className="text-foreground">{displayPhone(step.phone)}</strong>.</>} />
            <Shake nonce={shake}>
              <OtpInput id="code" label="Six-digit code" value={code} onChange={setCode} onComplete={(v) => void verify(v)} disabled={busy !== null} autoFocus />
            </Shake>
            <Button type="button" variant="cta" size="lg" className="mt-5 w-full" disabled={busy !== null || code.length !== 6} onClick={() => void verify(code)}>
              {busy === 'verify' ? <Spinner className="size-5" /> : null}
              Sign in
            </Button>
            <Resend at={step.resendAt} onResend={() => void sendCode()} />
            <Problem text={problem} />
          </div>
        ) : null}
      </StepSwap>
      <p className="mt-8 text-xs leading-relaxed text-muted-foreground">
        By continuing you agree that schools you apply to may see your profile and resume. We never show your phone number until you apply.
      </p>
    </div>
  );
}

function BackLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mb-5 inline-flex items-center gap-1.5 rounded-full text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden="true" /> All the ways in
    </button>
  );
}

function Resend({ at, onResend }: { at: number; onResend: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((at - Date.now()) / 1000)));
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil((at - Date.now()) / 1000))), 500);
    return () => clearInterval(t);
  }, [at]);
  return (
    <p className="mt-4 text-center text-sm text-muted-foreground">
      {left > 0 ? (
        <>Send again in {left}s</>
      ) : (
        <button type="button" className="font-semibold text-primary hover:underline" onClick={onResend}>
          Send a new code
        </button>
      )}
    </p>
  );
}

export function SignOutButton({ className }: { className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={className}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        // Signed out either way: the route clears the cookies even when the API is down.
        void postJson('/api/auth/sign-out', {}).then(() => window.location.assign('/'));
      }}
    >
      {busy ? <Spinner className="size-4" /> : null}
      Sign out
    </Button>
  );
}
