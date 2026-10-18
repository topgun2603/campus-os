import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Globe } from 'lucide-react';
import {
  Button,
  Field,
  Input,
  SelectContent,
  SelectItem,
  SelectRoot,
  SelectTrigger,
  SelectValue,
} from '../ui/index.js';
import { baseUrl, setSession, storedSlug } from './session.js';
import { outcomeFor } from './outcome.js';
import type { Step } from './outcome.js';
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
 * S1-WEB-04 made it work: a centred white card with three stacked fields on
 * flat grey, which said nothing about what this is or whose it is. S1-WEB-31
 * is the redesign, and it keeps every decision S1-WEB-04 took, because each
 * one was taken for a reason:
 *
 *   The tenant slug is asked for rather than read from the hostname. The
 *   console is one address in development and a subdomain per school in
 *   production, and a field that works in only one of those breaks silently
 *   in the other. (It is now prefilled from the last school signed into on
 *   this machine, which is a convenience and not a source of truth.)
 *
 *   Both ways in stay: an email and password for staff who have one, a code
 *   to a mobile for the many who do not. They are now a choice made before
 *   typing anything rather than a link under the form, because the person
 *   holding a slip of paper with a phone number on it should not have to
 *   read past a password field to find their way in.
 *
 *   An unknown school and a known one answer identically on the code path.
 *   Saying "no such school" turns this box into a way to ask which schools
 *   exist, so the sent message carries the line that tells somebody who
 *   mistyped it what to check instead.
 *
 * What is new is that the page says something before the form does. The left
 * panel is the ink surface - which every accent palette repaints, so a school
 * that chose teal meets teal here - and it carries what this is, in three
 * sentences a school can check us against.
 */
type Mode = 'password' | 'otp';

/**
 * A problem, and how loudly to say it.
 *
 * Two tones rather than one, because "those details do not go together" and
 * "those details are right and this login still does not open the console"
 * are different facts and the design system tints them differently. The
 * second is the no-permission state, and on this screen it is the only shape
 * it can take.
 */
type Problem = { tone: 'error' | 'noPermission'; text: string };

export interface SignInScreenProps {
  onSignedIn: () => void;
  locale: Locale;
  onLocale: (locale: Locale) => void;
}

export function SignInScreen({ onSignedIn, locale, onLocale }: SignInScreenProps) {
  const t = stringsFor(locale);
  const [mode, setMode] = useState<Mode>('password');
  // Prefilled from the last school signed into here. It is not a secret - it
  // is in the address bar - and it is the field a teacher is least likely to
  // know by heart.
  const [slug, setSlug] = useState(() => storedSlug());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const offline = useOffline();

  const fail = (text: string) => setProblem({ tone: 'error', text });

  /**
   * Hand a response to `outcomeFor` and do what it says.
   *
   * Every status the API can answer with is decided in one pure function, so
   * that "a wrong password, an unreachable API and an unknown school are three
   * different sentences" is a thing with a test rather than a thing spread
   * across three handlers.
   */
  const settle = async (step: Step, response: Response) => {
    const outcome = outcomeFor(step, response.status, t);
    if (outcome.kind === 'problem') return setProblem({ tone: outcome.tone, text: outcome.text });
    if (outcome.kind === 'sent') return setSent(true);
    await finish(response);
  };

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
      fail(t.signIn.unreachable);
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
    if (!slug.trim()) return fail(t.signIn.needSchool);
    setBusy(true);
    setProblem(null);
    const response = await post('/v1/auth/password', {
      tenantSlug: slug.trim(),
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (!response) return;
    await settle('password', response);
  };

  const requestCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!slug.trim()) return fail(t.signIn.needSchool);
    if (!phone.trim()) return fail(t.signIn.needPhone);
    setBusy(true);
    setProblem(null);
    const response = await post('/v1/auth/otp/request', {
      tenantSlug: slug.trim(),
      phone: phone.trim(),
    });
    setBusy(false);
    if (!response) return;
    // Sent whether or not that number is on the roll and whether or not the
    // school exists; throttled is the one refusal `outcomeFor` reports. Before
    // this item the screen said "sent, valid for five minutes" to somebody no
    // code was ever going to reach.
    await settle('request', response);
  };

  const verifyCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    const response = await post('/v1/auth/otp/verify', {
      tenantSlug: slug.trim(),
      phone: phone.trim(),
      code: code.trim(),
    });
    setBusy(false);
    if (!response) return;
    await settle('verify', response);
  };

  const chooseWay = (next: Mode) => {
    setMode(next);
    setSent(false);
    setProblem(null);
  };

  const submitLabel = busy
    ? t.signIn.signingIn
    : mode === 'password'
      ? t.signIn.signIn
      : sent
        ? t.signIn.verify
        : t.signIn.sendCode;

  return (
    <div className="signin">
      <div className="signin-stack">
        <motion.div
          className="signin-slab"
          /*
           * It rises into place; it does not fade in from nothing. Same rule
           * as the screen states: a component whose resting style is
           * invisible is a component that renders blank anywhere Framer's
           * first frame never runs.
           */
          initial={{ y: 10 }}
          animate={{ y: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
          {/*
            The identity half.

            Painted with surface.ink, which is one of the five properties every
            accent palette overrides - so this panel is the first place a
            school sees its own colour, and it is the same colour the nav rail
            will be a second later.
          */}
          <aside className="signin-brand">
            <div className="signin-mark">
              <span className="signin-wordmark ais-type-card-title">AI School</span>
              <span className="signin-console ais-type-section-label">{t.signIn.console}</span>
            </div>

            <p className="signin-pitch ais-type-card-title">{t.signIn.pitch}</p>

            {/*
              Three sentences, not a feature list. Each is something a school
              can hold us to, and the third is the product's own rule rather
              than a claim about it.
            */}
            <ul className="signin-points">
              {[t.signIn.points.one, t.signIn.points.two, t.signIn.points.three].map((point) => (
                <li key={point.lead} className="signin-point ais-type-meta">
                  <strong className="signin-point-lead">{point.lead}</strong> {point.text}
                </li>
              ))}
            </ul>
          </aside>

          <main className="signin-panel">
            <div className="signin-head">
              <div>
                <h1 className="ais-type-page-title">{t.signIn.title}</h1>
                <p className="signin-lead ais-type-body">{t.signIn.lead}</p>
              </div>

              {/*
                The language switch stays on this screen, and at the top of it.
                Somebody who cannot read the page cannot find a setting inside
                it - and cannot read a label saying "Language" either, which is
                why the globe is beside it.
              */}
              <div className="signin-lang">
                <Globe className="signin-lang-mark" aria-hidden="true" />
                {/*
                  The primitives rather than the one-element `Select`, for one
                  reason: Radix fills its own `SelectValue` from the matching
                  item after it mounts, so the convenience wrapper renders an
                  empty trigger on the server and for the frame before
                  hydration. On every other screen that is a flicker; here it
                  is the control that tells somebody who cannot read the page
                  which language they are looking at.
                */}
                <SelectRoot
                  value={locale}
                  onValueChange={(next) => {
                    storeLocale(next as Locale);
                    onLocale(next as Locale);
                  }}
                >
                  <SelectTrigger className="signin-lang-select" aria-label={t.signIn.languageLabel}>
                    <SelectValue>{LOCALE_NAMES[locale]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {LOCALES.map((code) => (
                      <SelectItem key={code} value={code}>
                        {LOCALE_NAMES[code]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </SelectRoot>
              </div>
            </div>

            {/*
              Offline, as a standing notice rather than an error after the
              fact. Sign-in is the one screen in the console that genuinely
              cannot queue - there is no session to queue under - so the honest
              thing is to say so before somebody types a password into it.
            */}
            {offline ? (
              <p className="signin-notice ais-type-meta" data-state="offline" role="status">
                {t.signIn.offline}
              </p>
            ) : null}

            <div className="signin-ways" role="group" aria-label={t.signIn.waysLabel}>
              <button
                type="button"
                className="signin-way ais-type-body"
                aria-pressed={mode === 'password'}
                onClick={() => chooseWay('password')}
              >
                {t.signIn.wayPassword}
              </button>
              <button
                type="button"
                className="signin-way ais-type-body"
                aria-pressed={mode === 'otp'}
                onClick={() => chooseWay('otp')}
              >
                {t.signIn.wayCode}
              </button>
            </div>

            <form
              className="signin-form"
              onSubmit={(event) => {
                // The handlers are async and a form's onSubmit is not, so the
                // promise is deliberately not awaited here: everything it
                // reports is reported through state, and a rejection would be
                // a bug in the handler rather than something this line could
                // act on.
                void (mode === 'password'
                  ? submitPassword(event)
                  : sent
                    ? verifyCode(event)
                    : requestCode(event));
              }}
            >
              <Field label={t.signIn.school} hint={t.signIn.schoolHint}>
                <Input
                  className="signin-input"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  autoComplete="organization"
                  placeholder="greenwood-public"
                  disabled={busy}
                />
              </Field>

              {mode === 'password' ? (
                <>
                  <Field label={t.signIn.email}>
                    <Input
                      className="signin-input"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="username"
                      disabled={busy}
                    />
                  </Field>
                  <Field label={t.signIn.password}>
                    {/*
                      A password typed on a phone at seven in the morning is
                      typed wrong, and the alternative to showing it is ten
                      attempts and a fifteen-minute lock.
                    */}
                    <span className="signin-reveal-wrap">
                      <Input
                        className="signin-input signin-input--reveal"
                        type={reveal ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="current-password"
                        disabled={busy}
                      />
                      <button
                        type="button"
                        className="signin-reveal"
                        onClick={() => setReveal(!reveal)}
                        aria-label={reveal ? t.signIn.hidePassword : t.signIn.showPassword}
                      >
                        {reveal ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                      </button>
                    </span>
                  </Field>
                </>
              ) : (
                <>
                  <Field label={t.signIn.phone}>
                    <Input
                      className="signin-input"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      autoComplete="tel"
                      placeholder="+919876543210"
                      disabled={busy}
                    />
                  </Field>
                  {sent ? (
                    <Field label={t.signIn.code} hint={t.signIn.codeLate}>
                      {/* A span, not a paragraph: this sits inside the
                          field's own <label>, which takes phrasing content. */}
                      <span className="signin-sent ais-type-meta" role="status">
                        {t.signIn.codeSent}
                      </span>
                      <Input
                        className="signin-input signin-input--code"
                        inputMode="numeric"
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        autoComplete="one-time-code"
                        disabled={busy}
                      />
                    </Field>
                  ) : null}
                </>
              )}

              {/*
                Beside the thing it is about, above the button that caused it,
                and tinted with the state it belongs to rather than set in bare
                red. A person who has just pressed a button looks where the
                button is.
              */}
              {problem ? (
                <p
                  className="signin-problem ais-type-body"
                  data-state={problem.tone === 'error' ? 'error' : 'no-permission'}
                  role="alert"
                >
                  {problem.text}
                </p>
              ) : null}

              <Button type="submit" size="lg" disabled={busy} className="signin-submit">
                {submitLabel}
              </Button>
            </form>

            <section className="signin-sso">
              <h2 className="signin-or ais-type-section-label">{t.signIn.ssoTitle}</h2>
              <div className="signin-sso-row">
                {/*
                  Present and disabled, not hidden. A school that was promised
                  Google sign-in should see that we know it is missing rather
                  than wonder whether they were sold something else.
                */}
                <Button variant="secondary" disabled className="signin-sso-button">
                  Google
                </Button>
                <Button variant="secondary" disabled className="signin-sso-button">
                  Microsoft
                </Button>
              </div>
              <p className="signin-note ais-type-meta">{t.signIn.ssoNotReady}</p>
            </section>
          </main>
        </motion.div>

        {/*
          Under the slab rather than inside the ink panel, because it is the
          one line here that somebody on a phone must still be able to read -
          and the panel's three sentences are the part that gets out of the
          way at that width.
        */}
        <p className="signin-help ais-type-meta">{t.signIn.help}</p>
      </div>
    </div>
  );
}

/**
 * Whether this device currently has no connection.
 *
 * `=== false` rather than `!navigator.onLine`: a renderer with no browser
 * behind it has a navigator with no `onLine` at all, and `!undefined` would
 * put a standing offline notice on a screen that is perfectly online.
 */
function useOffline(): boolean {
  const [offline, setOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false,
  );

  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  return offline;
}
