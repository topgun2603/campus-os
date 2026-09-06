import { useState } from 'react';
import { motion } from 'framer-motion';
import { Button } from '../components/index.js';
import { baseUrl, setSession } from './session.js';
import { LOCALES, LOCALE_NAMES, stringsFor, storeLocale } from '../i18n/strings.js';
import type { Locale } from '../i18n/strings.js';

/**
 * Sign in.
 *
 * The first screen anybody meets, and the only one they meet before somebody
 * has explained anything to them - which is why it is the screen that is
 * translated, and why every message on it says what to do rather than what
 * went wrong.
 *
 * Two ways in, because a school has both: an email and password for staff who
 * have one, and a code to a mobile for the many who do not. The tenant slug is
 * asked for rather than read from the hostname, because the console is served
 * from one address in development and from a subdomain per school in
 * production, and a field that only works in one of those is a field that
 * breaks silently in the other.
 */
type Mode = 'password' | 'otp';

export interface SignInScreenProps {
  onSignedIn: () => void;
  locale: Locale;
  onLocale: (locale: Locale) => void;
}

export function SignInScreen({ onSignedIn, locale, onLocale }: SignInScreenProps) {
  const t = stringsFor(locale);
  const [mode, setMode] = useState<Mode>('password');
  const [slug, setSlug] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const post = async (path: string, body: unknown): Promise<Response | null> => {
    try {
      return await fetch(`${baseUrl()}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      // Never "check your connection": it is usually our fault and it teaches
      // people the software is unreliable. What matters to somebody standing
      // at a login box is that their password did not go anywhere.
      setError(t.unreachable);
      return null;
    }
  };

  const finish = async (response: Response) => {
    const pair = (await response.json()) as {
      accessToken: string;
      refreshToken: string;
      expiresIn: number;
    };
    setSession(
      { accessToken: pair.accessToken, expiresIn: pair.expiresIn, tenantSlug: slug.trim() },
      pair.refreshToken,
    );
    onSignedIn();
  };

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!slug.trim()) return setError(t.needSchool);
    setBusy(true);
    setError(null);
    const response = await post('/v1/auth/password', {
      tenantSlug: slug.trim(),
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (!response) return;
    // One message for a wrong school, a wrong address and a wrong password.
    // Saying which was wrong tells somebody guessing which half to keep.
    if (!response.ok) return setError(t.wrongDetails);
    await finish(response);
  };

  const requestCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!slug.trim()) return setError(t.needSchool);
    setBusy(true);
    setError(null);
    const response = await post('/v1/auth/otp/request', {
      tenantSlug: slug.trim(),
      phone: phone.trim(),
    });
    setBusy(false);
    if (!response) return;
    // Sent either way, whether or not that number is on the roll: answering
    // differently turns this box into a way to ask whether a person exists.
    setSent(true);
  };

  const verifyCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const response = await post('/v1/auth/otp/verify', {
      tenantSlug: slug.trim(),
      phone: phone.trim(),
      code: code.trim(),
    });
    setBusy(false);
    if (!response) return;
    if (!response.ok) return setError(t.wrongDetails);
    await finish(response);
  };

  return (
    <div className="signin">
      <motion.main
        className="signin-card"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
        <h1 className="ais-type-page-title">{t.signInTitle}</h1>
        <p className="signin-lead ais-type-body">{t.signInLead}</p>

        <form
          className="signin-form"
          onSubmit={(event) => {
            // The handlers are async and a form's onSubmit is not, so the
            // promise is deliberately not awaited here: everything it reports
            // is reported through state, and a rejection would be a bug in the
            // handler rather than something this line could act on.
            void (mode === 'password'
              ? submitPassword(event)
              : sent
                ? verifyCode(event)
                : requestCode(event));
          }}
        >
          <Field label={t.school} hint={t.schoolHint}>
            <input
              className="signin-input ais-type-body"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              autoComplete="organization"
              placeholder="greenwood-public"
            />
          </Field>

          {mode === 'password' ? (
            <>
              <Field label={t.email}>
                <input
                  className="signin-input ais-type-body"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
                />
              </Field>
              <Field label={t.password}>
                <input
                  className="signin-input ais-type-body"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </Field>
            </>
          ) : (
            <>
              <Field label={t.phone}>
                <input
                  className="signin-input ais-type-body"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  autoComplete="tel"
                  placeholder="+919876543210"
                />
              </Field>
              {sent ? (
                <Field label={t.code} hint={t.codeSent}>
                  <input
                    className="signin-input ais-type-body"
                    inputMode="numeric"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    autoComplete="one-time-code"
                  />
                </Field>
              ) : null}
            </>
          )}

          {error ? (
            <p className="signin-error ais-type-body" role="alert">
              {error}
            </p>
          ) : null}

          <Button type="submit" disabled={busy}>
            {busy ? t.signingIn : mode === 'password' ? t.signIn : sent ? t.verify : t.sendCode}
          </Button>
        </form>

        <button
          type="button"
          className="signin-switch ais-type-meta"
          onClick={() => {
            setMode(mode === 'password' ? 'otp' : 'password');
            setSent(false);
            setError(null);
          }}
        >
          {mode === 'password' ? t.useCode : t.usePassword}
        </button>

        <section className="signin-sso">
          <h2 className="ais-type-section-label">{t.ssoTitle}</h2>
          <div className="signin-sso-row">
            {/*
              Present and disabled, not hidden. A school that was promised
              Google sign-in should see that we know it is missing rather than
              wonder whether they were sold something else.
            */}
            <Button variant="secondary" disabled>
              Google
            </Button>
            <Button variant="secondary" disabled>
              Microsoft
            </Button>
          </div>
          <p className="signin-note ais-type-meta">{t.ssoNotReady}</p>
        </section>

        <section className="signin-lang">
          <label className="ais-type-meta" htmlFor="locale">
            {t.languageLabel}
          </label>
          <select
            id="locale"
            className="signin-select ais-type-meta"
            value={locale}
            onChange={(e) => {
              const next = e.target.value as Locale;
              storeLocale(next);
              onLocale(next);
            }}
          >
            {LOCALES.map((code) => (
              <option key={code} value={code}>
                {LOCALE_NAMES[code]}
              </option>
            ))}
          </select>
          <p className="signin-note ais-type-meta">{t.languagePartial}</p>
        </section>
      </motion.main>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="signin-field">
      <span className="signin-label ais-type-section-label">{label}</span>
      {children}
      {hint ? <span className="signin-hint ais-type-meta">{hint}</span> : null}
    </label>
  );
}
