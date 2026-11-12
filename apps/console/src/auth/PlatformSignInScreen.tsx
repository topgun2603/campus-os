import { useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Lock, LogIn, Mail, ShieldCheck } from 'lucide-react';
import { Button, Field, Input } from '../ui/index.js';
import { stringsFor } from '../i18n/strings.js';
import type { Locale } from '../i18n/strings.js';
import { cn } from '../lib/cn.js';
import { CampusLogo } from './CampusMark.js';
import { googleIdToken } from './firebase.js';
import { outcomeFor } from './outcome.js';
import { PLATFORM_SLUG } from './portal.js';
import { baseUrl, setSession } from './session.js';
import { GoogleMark, IconInput, SignInProblem, useOffline, type Problem } from './SignInScreen.js';
import { TwoFactorStep, twoFactorAsked, type TokenPair, type TwoFactorChallenge } from './TwoFactorStep.js';

/**
 * The platform team's sign-in, on its own address (S4-PLT-53).
 *
 * The schools' sign-in is a Diwali night with a school field, a code to a
 * mobile and four things the product does. None of that is for this page's
 * reader: the team is a handful of people who know what Campus OS is, and they
 * sign in with an email. So it is a plain card on paper, with the school code
 * fixed to the platform tenant, and the second step every operator owes
 * (S4-PLT-46) exactly as the schools' page runs it.
 *
 * What the API answers is decided by the same `outcomeFor`; only the words
 * change, because "that school, email and password" names a field this page
 * does not have.
 */
export interface PlatformSignInScreenProps {
  onSignedIn: () => void;
  locale: Locale;
  /** The schools' address, for somebody who came to the wrong door. */
  schoolsHref: string;
  sessionEnded?: boolean;
}

const FIELD = 'min-h-[var(--cos-layout-touch-target)]';

export function PlatformSignInScreen({ onSignedIn, locale, schoolsHref, sessionEnded = false }: PlatformSignInScreenProps) {
  const t = stringsFor(locale);
  const p = t.signIn.platform;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [twoFactor, setTwoFactor] = useState<TwoFactorChallenge | null>(null);
  const offline = useOffline();

  const post = async (path: string, body: unknown): Promise<Response | null> => {
    try {
      return await fetch(`${baseUrl()}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      setProblem({ tone: 'error', text: t.signIn.unreachable });
      return null;
    }
  };

  const signedIn = (pair: TokenPair) => {
    setSession({ accessToken: pair.accessToken, expiresIn: pair.expiresIn, tenantSlug: PLATFORM_SLUG }, pair.refreshToken);
    onSignedIn();
  };

  /** `outcomeFor` decides; this page only says it in its own words. */
  const settle = async (response: Response, notHere: string) => {
    const asked = await twoFactorAsked(response);
    if (asked) return setTwoFactor(asked);
    const outcome = outcomeFor('password', response.status, t);
    if (outcome.kind === 'problem') {
      const text = response.status === 403 ? p.noAccess : response.status < 500 ? notHere : outcome.text;
      return setProblem({ tone: outcome.tone, text });
    }
    signedIn((await response.json()) as TokenPair);
  };

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    const response = await post('/v1/auth/password', { tenantSlug: PLATFORM_SLUG, email: email.trim(), password });
    setBusy(false);
    if (response) await settle(response, p.wrongDetails);
  };

  const signInWithGoogle = async () => {
    setProblem(null);
    let idToken: string | null;
    try {
      idToken = await googleIdToken();
    } catch {
      return setProblem({ tone: 'error', text: t.signIn.googleFailed });
    }
    if (!idToken) return;
    setBusy(true);
    const response = await post('/v1/auth/firebase', { tenantSlug: PLATFORM_SLUG, idToken });
    setBusy(false);
    if (response) await settle(response, p.googleNotHere);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-[var(--cos-space-base)] py-[var(--cos-space-loose)] text-foreground" data-portal="platform">
      <motion.main
        className="flex w-full max-w-[420px] flex-col gap-4 rounded-card border border-border bg-card p-[var(--cos-space-section)] shadow-raised"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="flex items-center justify-between gap-3">
          <CampusLogo />
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[12px] font-bold uppercase tracking-label text-primary" data-part="badge">
            <ShieldCheck className="size-4" aria-hidden="true" />
            {p.badge}
          </span>
        </div>

        {twoFactor ? (
          <TwoFactorStep
            t={t}
            step={twoFactor}
            post={post}
            offline={offline}
            onDone={signedIn}
            onBack={() => {
              setTwoFactor(null);
              setPassword('');
              setProblem(null);
            }}
          />
        ) : (
          <>
            <div>
              <h1 className="m-0 font-display text-[26px] font-extrabold tracking-tight">{p.title}</h1>
              <p className="mx-0 mb-0 mt-1 text-[14px] text-muted-foreground">{p.lead}</p>
            </div>

            {offline ? (
              <p className="cos-type-meta m-0 rounded-inner bg-[var(--cos-state-offline-bg)] px-[var(--cos-space-base)] py-[var(--cos-space-tight)] text-[var(--cos-state-offline-ink)]" data-state="offline" role="status">
                {t.signIn.offline}
              </p>
            ) : null}

            {sessionEnded ? (
              <p className="cos-type-meta m-0 rounded-inner bg-[var(--cos-tint-amber-bg)] px-[var(--cos-space-base)] py-[var(--cos-space-tight)] text-[var(--cos-tint-amber-ink)]" data-state="session-ended" role="status">
                <strong>{t.signIn.sessionEnded}.</strong> {t.signIn.sessionEndedLead}
              </p>
            ) : null}

            <form className="flex flex-col gap-3" onSubmit={(event) => void submitPassword(event)}>
              <Field label={t.signIn.email}>
                <IconInput icon={Mail}>
                  <Input className={FIELD} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" disabled={busy} data-field="email" />
                </IconInput>
              </Field>
              <Field label={t.signIn.password}>
                <IconInput icon={Lock}>
                  <Input
                    className={cn(FIELD, 'pr-[var(--cos-layout-touch-target)]')}
                    type={reveal ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    disabled={busy}
                    data-field="password"
                  />
                  <Button
                    variant="ghost"
                    className="absolute inset-y-0 right-0 h-auto w-[var(--cos-layout-touch-target)] rounded-chip px-0 hover:bg-transparent [&_svg]:size-5"
                    onClick={() => setReveal(!reveal)}
                    aria-label={reveal ? t.signIn.hidePassword : t.signIn.showPassword}
                  >
                    {reveal ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                  </Button>
                </IconInput>
              </Field>

              <button type="button" className="self-end text-[14px] font-semibold text-primary hover:underline" aria-expanded={forgotOpen} onClick={() => setForgotOpen(!forgotOpen)}>
                {t.signIn.forgot}
              </button>
              {forgotOpen ? (
                <p className="m-0 rounded-inner bg-muted px-3 py-2 text-[13px] text-muted-foreground" role="status">
                  {p.help}
                </p>
              ) : null}

              {problem ? <SignInProblem problem={problem} /> : null}

              <Button type="submit" size="lg" disabled={busy} className="min-h-12 w-full text-[16px] font-bold" data-action="sign-in">
                <LogIn aria-hidden="true" />
                {busy ? t.signIn.signingIn : t.signIn.signIn}
              </Button>
            </form>

            <Button variant="secondary" disabled={busy} data-action="google" onClick={() => void signInWithGoogle()} className="min-h-11 border border-border">
              <GoogleMark />
              {t.signIn.ssoGoogle}
            </Button>

            <p className="m-0 border-t border-border pt-4 text-center text-[14px] text-muted-foreground">
              {p.schoolStaff}{' '}
              <a className="font-semibold text-primary hover:underline" href={schoolsHref} data-action="schools">
                {p.schoolStaffLink}
              </a>
            </p>
          </>
        )}
      </motion.main>
    </div>
  );
}
