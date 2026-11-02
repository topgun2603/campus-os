'use client';

/**
 * The other two ways in, beside the phone code (S4-PUB-26): Continue with
 * Google, and an email link Firebase sends. The pieces the sign-in, sign-up
 * and email-link pages share; the flows that string them together are in
 * flows.tsx.
 *
 * Every state is drawn: the Google window opening, closed, blocked; the link
 * being sent, sent, sent again; an address that is not one; no network;
 * Google or email not switched on for this site; and the server having no
 * Firebase at all, when only the phone code is offered and the page says so.
 */
import { ArrowLeft, ArrowRight, Clock, Mail, MailCheck, Smartphone, UserRoundPlus } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import type { Strings } from '../i18n.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Alert, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Appear, Spinner, useOnline } from '../ui/motion.tsx';
import type { FirebaseFailure, Proof } from './firebase.ts';
import { looksLikeEmail, proveWithGoogle, sendEmailLink, warmFirebase } from './firebase.ts';
import { AuthHeading } from './shell.tsx';

export interface Methods {
  google: boolean;
  emailLink: boolean;
}

/** Google's own four-colour G, as its sign-in guidelines ask a "Continue with Google" button to carry. */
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

/** A Firebase failure, in the page's words, and how loudly to say it. */
export function failureText(t: Strings, reason: FirebaseFailure, way: 'google' | 'email'): { tone: 'error' | 'info' | 'offline'; text: string } {
  switch (reason) {
    case 'closed':
      return { tone: 'info', text: t.googleClosed };
    case 'blocked':
      return { tone: 'error', text: t.googleBlocked };
    case 'offline':
      return { tone: 'offline', text: t.errOffline };
    case 'unavailable':
      return { tone: 'info', text: way === 'google' ? t.googleUnavailable : t.emailUnavailable };
    case 'busy':
      return { tone: 'error', text: t.errFirebaseBusy };
    case 'invalidEmail':
      return { tone: 'error', text: t.emailError };
    case 'wrongEmail':
      return { tone: 'error', text: t.linkWrongEmail };
    case 'expired':
      return { tone: 'error', text: t.linkExpiredBody };
    default:
      return { tone: 'error', text: t.errServer };
  }
}

const wayButton =
  'h-12 w-full justify-center gap-3 rounded-button border-border bg-card text-[15px] font-bold text-foreground shadow-[0_1px_2px_rgba(16,24,40,0.05)] hover:border-primary/40 hover:bg-card';

/** "or use your mobile number", on a rule. */
export function OrDivider({ label }: { label: string }) {
  return (
    <div className="my-6 flex items-center gap-3 text-[13px] font-semibold text-muted-foreground" role="separator" aria-label={label}>
      <span className="h-px flex-1 bg-border" />
      {label}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

/**
 * Continue with Google, Continue with email, then the divider over the phone
 * form. With Firebase off on the server, a note in their place says the
 * phone number works as always.
 */
export function QuickWays({ t, methods, onProof, onEmail, disabled }: {
  t: Strings;
  methods: Methods;
  onProof: (proof: Proof) => void;
  onEmail: () => void;
  disabled?: boolean;
}) {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<FirebaseFailure | null>(null);
  const anyWay = methods.google || methods.emailLink;
  useEffect(() => {
    if (anyWay) warmFirebase();
  }, [anyWay]);

  if (!anyWay) {
    return (
      <div data-state="waysOff">
        <Alert tone="info">{t.waysOff}</Alert>
        <div className="h-6" />
      </div>
    );
  }

  const google = async () => {
    if (!online) {
      setProblem('offline');
      return;
    }
    setBusy(true);
    setProblem(null);
    const r = await proveWithGoogle();
    setBusy(false);
    if (r.ok) onProof(r.proof);
    else setProblem(r.reason);
  };
  const shown = problem ? failureText(t, problem, 'google') : null;

  return (
    <div data-state="ways">
      <div className="grid gap-3">
        {methods.google ? (
          <Button type="button" variant="outline" className={wayButton} onClick={() => void google()} disabled={busy || disabled} aria-disabled={busy || undefined}>
            {busy ? <Spinner className="size-5" /> : <GoogleMark className="size-5" />}
            {busy ? t.openingGoogle : t.continueGoogle}
          </Button>
        ) : null}
        {methods.emailLink ? (
          <Button type="button" variant="outline" className={wayButton} onClick={onEmail} disabled={busy || disabled}>
            <Mail className="size-5 text-primary" aria-hidden="true" />
            {t.continueEmail}
          </Button>
        ) : null}
      </div>
      <Appear show={shown !== null} id={problem ?? 'none'}>
        {shown ? (
          <Alert tone={shown.tone} className="mt-4">
            {shown.text}
          </Alert>
        ) : null}
      </Appear>
      <OrDivider label={t.orPhone} />
    </div>
  );
}

/** Seconds left on a countdown, ticking twice a second. */
export function useCountdown(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-ml-2 mb-6 inline-flex items-center gap-1.5 rounded-button px-2 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {label}
    </button>
  );
}

function StepIcon({ children, tone = 'secondary' }: { children: ReactNode; tone?: 'secondary' | 'cta' }) {
  return (
    <div
      className={cn(
        'mb-6 flex size-14 items-center justify-center rounded-[18px]',
        tone === 'cta' ? 'bg-cta/25 text-cta-foreground' : 'bg-secondary text-secondary-foreground',
      )}
    >
      {children}
    </div>
  );
}

/** The address, then "Email me a sign-in link". */
export function EmailStep({ t, initial = '', continueUrl, onBack, onSent }: {
  t: Strings;
  initial?: string;
  continueUrl: () => string;
  onBack: () => void;
  onSent: (email: string) => void;
}) {
  const id = useId();
  const online = useOnline();
  const [email, setEmail] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState(false);
  const [problem, setProblem] = useState<FirebaseFailure | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!looksLikeEmail(email)) {
      setFieldError(true);
      return;
    }
    if (!online) {
      setProblem('offline');
      return;
    }
    setBusy(true);
    setProblem(null);
    const r = await sendEmailLink(email.trim(), continueUrl());
    setBusy(false);
    if (r.ok) onSent(email.trim().toLowerCase());
    else if (r.reason === 'invalidEmail') setFieldError(true);
    else setProblem(r.reason);
  };
  const shownReason = !online ? 'offline' : problem;
  const shown = shownReason ? failureText(t, shownReason, 'email') : null;

  return (
    <form noValidate onSubmit={(e) => void submit(e)} data-state="email">
      <BackButton label={t.back} onClick={onBack} />
      <StepIcon>
        <Mail className="size-7" aria-hidden="true" />
      </StepIcon>
      <AuthHeading title={t.continueEmail} body={t.emailHint} />
      <Field id={id} label={t.emailLabel} error={fieldError ? t.emailError : null}>
        <Input
          id={id}
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setFieldError(false);
          }}
          disabled={busy}
          autoFocus
          aria-invalid={fieldError || undefined}
          aria-describedby={fieldError ? `${id}-error` : undefined}
          className={cn('h-12 text-base', fieldError && 'border-destructive/70 focus-visible:border-destructive')}
        />
      </Field>
      <Appear show={shown !== null} id={shownReason ?? 'none'}>
        {shown ? (
          <Alert tone={shown.tone} className="mt-5">
            {shown.text}
          </Alert>
        ) : null}
      </Appear>
      <div className="mt-6">
        <Button type="submit" variant="cta" size="lg" className="h-12 w-full" disabled={busy || !online} aria-disabled={busy || undefined}>
          {busy ? (
            <>
              <Spinner className="size-5" />
              {t.sendingLink}
            </>
          ) : (
            <>
              {t.sendLink}
              <ArrowRight aria-hidden="true" />
            </>
          )}
        </Button>
      </div>
    </form>
  );
}

/** "Check your email": the address, open it here, send again after half a minute, or another address. */
export function LinkSentStep({ t, email, continueUrl, onChangeEmail, resendAfterSeconds = 30 }: {
  t: Strings;
  email: string;
  continueUrl: () => string;
  onChangeEmail: () => void;
  resendAfterSeconds?: number;
}) {
  const online = useOnline();
  const [resendAt, setResendAt] = useState(() => Date.now() + resendAfterSeconds * 1000);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);
  const [problem, setProblem] = useState<FirebaseFailure | null>(null);
  const left = useCountdown(resendAt);

  const resend = async () => {
    setBusy(true);
    setProblem(null);
    setResent(false);
    const r = await sendEmailLink(email, continueUrl());
    setBusy(false);
    if (!r.ok) {
      setProblem(r.reason);
      return;
    }
    setResent(true);
    setResendAt(Date.now() + resendAfterSeconds * 1000);
  };
  const shownReason = !online ? 'offline' : problem;
  const shown = shownReason ? failureText(t, shownReason, 'email') : null;

  return (
    <div data-state="linkSent">
      <BackButton label={t.useOtherEmail} onClick={onChangeEmail} />
      <StepIcon tone="cta">
        <MailCheck className="size-7" aria-hidden="true" />
      </StepIcon>
      <AuthHeading
        title={t.linkSentTitle}
        body={
          <>
            {t.linkSentBody} <span className="break-all font-semibold text-foreground">{email}</span>.
          </>
        }
      />
      <ul className="grid gap-3 text-[15px] leading-relaxed text-foreground/85">
        <li className="flex gap-3 rounded-[18px] border bg-secondary/40 p-4">
          <Smartphone className="mt-0.5 size-5 flex-none text-primary" aria-hidden="true" />
          {t.linkSentOpen}
        </li>
        <li className="flex gap-3 rounded-[18px] border bg-card p-4">
          <Mail className="mt-0.5 size-5 flex-none text-primary" aria-hidden="true" />
          {t.linkSentSpam}
        </li>
      </ul>
      <div className="mt-4">
        <Appear show={shown !== null} id={shownReason ?? 'none'}>
          {shown ? <Alert tone={shown.tone}>{shown.text}</Alert> : null}
        </Appear>
        <Appear show={resent && shown === null} id="resent">
          <Alert tone="success">{t.linkResent}</Alert>
        </Appear>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
        {left > 0 ? (
          <span className="inline-flex items-center gap-1.5 font-medium tabular-nums text-muted-foreground" aria-live="off">
            <Clock className="size-4" aria-hidden="true" />
            {t.resendLinkIn(left)}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => void resend()}
            disabled={busy || !online}
            className="inline-flex items-center gap-1.5 rounded-button font-bold text-primary transition-colors hover:text-deep disabled:opacity-55"
          >
            {busy ? <Spinner className="size-4" /> : null}
            {t.resendLink}
          </button>
        )}
      </div>
    </div>
  );
}

/** Who Google or the email link said this is, with a way to start over as somebody else. */
export function IdentityChip({ t, proof, onChange }: { t: Strings; proof: Proof; onChange: () => void }) {
  const initial = (proof.name || proof.email).trim().charAt(0).toUpperCase();
  return (
    <div className="mb-6 flex items-center gap-3 rounded-[20px] border bg-secondary/40 p-3 pr-4">
      <span aria-hidden="true" className="flex size-10 flex-none items-center justify-center rounded-full bg-primary text-base font-extrabold text-primary-foreground">
        {initial}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          {proof.provider === 'google' ? <GoogleMark className="size-3.5" /> : <Mail className="size-3.5" aria-hidden="true" />}
          {t.signedInWith}
        </span>
        <span className="block break-all text-[15px] font-bold leading-snug">{proof.email}</span>
      </span>
      <button type="button" onClick={onChange} className="flex-none rounded-button px-2 py-1 text-sm font-bold text-primary hover:bg-accent">
        {t.useOtherAccount}
      </button>
    </div>
  );
}

/** A proved email with no account: make one with it, or add it to the phone's account. */
export function NoAccountStep({ t, proof, onCreate, onPhone, onBack }: {
  t: Strings;
  proof: Proof;
  onCreate: () => void;
  onPhone: () => void;
  onBack: () => void;
}) {
  const choice = (Icon: typeof Mail, title: string, body: string, onClick: () => void, accent: boolean) => (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group flex w-full items-start gap-3 rounded-[20px] border-2 bg-card p-4 text-left transition-[border-color,background-color,box-shadow] hover:border-primary/50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30',
        accent ? 'border-primary/40 bg-secondary/40' : 'border-border',
      )}
    >
      <span className={cn('flex size-10 flex-none items-center justify-center rounded-[14px]', accent ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground/70')}>
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold leading-snug">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{body}</span>
      </span>
      <ArrowRight className="mt-2.5 size-4 flex-none text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </button>
  );
  return (
    <div data-state="noAccount">
      <BackButton label={t.tryAnotherWay} onClick={onBack} />
      <StepIcon>
        <UserRoundPlus className="size-7" aria-hidden="true" />
      </StepIcon>
      <AuthHeading
        title={t.noAccountTitle}
        body={
          <>
            <span className="break-all font-semibold text-foreground">{proof.email}</span> {t.noAccountBody}
          </>
        }
      />
      <div className="grid gap-3">
        {choice(UserRoundPlus, t.noAccountCreate, t.noAccountCreateBody, onCreate, true)}
        {choice(Smartphone, t.noAccountPhone, t.noAccountPhoneBody, onPhone, false)}
      </div>
    </div>
  );
}

/** While the server decides which account a proof belongs to. */
export function Resolving({ t, title = t.signingIn, body }: { t: Strings; title?: string; body?: string }) {
  return (
    <div data-state="resolving" aria-busy="true" className="flex flex-col items-start">
      <StepIcon>
        <Spinner className="size-7" />
      </StepIcon>
      <AuthHeading title={title} body={body} />
    </div>
  );
}
