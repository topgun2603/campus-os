import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Globe, TimerReset } from 'lucide-react';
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
import { cn } from '../lib/cn.js';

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

/*
 * The page behind the slab, as utilities on the shadcn layer (S4-WEB-28).
 *
 * The one screen with no shell around it, so it carries its own centring -
 * top-aligned under 880px, because centring a tall form on a short screen puts
 * the heading above the viewport and the person lands halfway down their own
 * page. Section down the page and base across it: at 390px the side gutter is
 * what stops the slab touching the edge, and 32px there would cost a tenth of
 * the screen's width.
 *
 * A place behind the card rather than a colour. Two soft glows, both built from
 * tokens an accent palette overrides - so a school that chose teal sees teal
 * here, and nobody wrote teal down. The accent sits up and to the left,
 * catching the card's top edge; the ink sits down and to the right, echoing the
 * card's own brand half. Kept faint on purpose: this is a screen people open at
 * seven in the morning to get past. oklab rather than srgb for the mix, because
 * srgb mixes a saturated colour towards transparent through a muddy grey.
 *
 * Then an exercise book's ruled squares, faint, fading out before the edges -
 * the one detail here that only a school would have. Drawn from the hairline
 * token, so in dark it becomes faint light lines without a second set of
 * values, and masked towards the edges because a grid that runs to the border
 * reads as wallpaper. The mask only reads alpha, so its opaque stop is a token
 * rather than a colour typed here.
 *
 * Exported because main.tsx's resuming and context-failed screens stand on the
 * same page.
 */
const SIGNIN_PAGE =
  'relative isolate flex min-h-screen items-start justify-center overflow-hidden bg-background ' +
  'px-[var(--ais-space-base)] py-[var(--ais-space-loose)] ' +
  'min-[880px]:items-center min-[880px]:py-[var(--ais-space-section)] ' +
  'bg-[image:radial-gradient(ellipse_62%_58%_at_20%_16%,color-mix(in_oklab,var(--ais-color-accent-indigo)_22%,transparent),transparent_72%),radial-gradient(ellipse_58%_54%_at_84%_90%,color-mix(in_oklab,var(--ais-color-surface-ink)_19%,transparent),transparent_72%)] ' +
  'before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:opacity-90 ' +
  'before:bg-[image:linear-gradient(var(--ais-color-border-hairline)_1px,transparent_1px),linear-gradient(90deg,var(--ais-color-border-hairline)_1px,transparent_1px)] ' +
  'before:bg-[size:28px_28px] before:bg-center ' +
  'before:[mask-image:radial-gradient(ellipse_72%_68%_at_50%_46%,var(--ais-color-surface-card)_30%,transparent_80%)]';

/*
 * The mobile minimum, on every field. The shadcn input is 36px tall, which is
 * right beside a table and wrong under a thumb.
 */
const FIELD = 'min-h-[var(--ais-layout-touch-target)]';

/** One of the two ways in. Pressed is the selected pill, not a filled button. */
const WAY =
  'min-h-[var(--ais-layout-touch-target)] rounded-pill text-muted-foreground hover:bg-transparent ' +
  'aria-pressed:bg-accent aria-pressed:text-accent-foreground';

/*
 * Resuming, and a context that would not load: the half-second before the
 * console appears and the rare morning it does not. A plain centred card - the
 * slab belongs to the form, and a skeleton inside a two-column identity panel
 * is a loading state pretending to be a page.
 */
const SIGNIN_CARD =
  'flex w-full max-w-[380px] flex-col gap-[var(--ais-space-base)] rounded-card ' +
  'border border-border bg-card p-[var(--ais-space-section)] shadow-raised';

export { SIGNIN_CARD, SIGNIN_PAGE };

/**
 * A problem, and how loudly to say it.
 *
 * Two tones rather than one, because "those details do not go together" and
 * "those details are right and this login still does not open the console"
 * are different facts and the design system tints them differently. The
 * second is the no-permission state, and on this screen it is the only shape
 * it can take.
 */
export type Problem = { tone: 'error' | 'noPermission'; text: string };

export interface SignInScreenProps {
  onSignedIn: () => void;
  locale: Locale;
  onLocale: (locale: Locale) => void;
  /** The session ran out under somebody's hands; say so above the form (S4-WEB-31). */
  sessionEnded?: boolean;
}

export function SignInScreen({
  onSignedIn,
  locale,
  onLocale,
  sessionEnded = false,
}: SignInScreenProps) {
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
      {
        accessToken: pair.accessToken,
        expiresIn: pair.expiresIn,
        tenantSlug: slug.trim(),
      },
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
    <div className={SIGNIN_PAGE}>
      {/* Wide enough for two readable columns and no wider. A sign-in page
          that fills a 27-inch monitor is a sign-in page nobody can find the
          form on. */}
      <div className="flex w-full max-w-[460px] flex-col items-center gap-[var(--ais-space-base)] min-[880px]:max-w-[920px]">
        <motion.div
          /*
           * One slab rather than a card on a field of grey, and the one
           * raised thing on the page. One column under 880px. Its corners
           * clip the ink half so that half needs none of its own.
           */
          className="grid w-full grid-cols-[minmax(0,1fr)] overflow-hidden rounded-section border border-border bg-card shadow-raised min-[880px]:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)]"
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
          <aside className="flex flex-col gap-[var(--ais-space-base)] bg-ink p-[var(--ais-space-loose)] text-ink-foreground min-[880px]:gap-[var(--ais-space-loose)] min-[880px]:p-[var(--ais-space-section)]">
            <div className="flex flex-col gap-[var(--ais-space-tight)]">
              {/* A step above its own subtitle and below the page's heading,
                  which is the rank it has: this screen belongs to the school. */}
              <span className="text-card-title font-black tracking-card-title">AI School</span>
              <span className="ais-type-section-label text-ink-muted">{t.signIn.console}</span>
            </div>

            {/* Pushed to the bottom of the panel, because everything stacked at
                the top leaves a third of it empty and reads as a page that did
                not finish loading. Balanced, so "it." is not orphaned. */}
            <p className="ais-type-card-title mx-0 mb-0 mt-auto text-balance text-ink-foreground">
              {t.signIn.pitch}
            </p>

            {/*
              Three sentences, not a feature list. Each is something a school
              can hold us to, and the third is the product's own rule rather
              than a claim about it. A rule between them rather than a bullet.
              They step aside on a phone: somebody there came to sign in, and a
              panel of copy between them and the first field is one they scroll
              past every morning.
            */}
            <ul className="m-0 hidden list-none flex-col gap-[var(--ais-space-base)] p-0 text-ink-muted min-[880px]:flex">
              {[t.signIn.points.one, t.signIn.points.two, t.signIn.points.three].map((point) => (
                <li
                  key={point.lead}
                  className="ais-type-meta border-t border-[var(--ais-color-border-on-ink)] pt-[var(--ais-space-base)]"
                >
                  <strong className="font-bold text-ink-foreground">{point.lead}</strong> {point.text}
                </li>
              ))}
            </ul>
          </aside>

          <main className="flex min-w-0 flex-col gap-[var(--ais-space-loose)] bg-card p-[var(--ais-space-loose)] min-[880px]:p-[var(--ais-space-section)]">
            <div className="flex flex-col items-start justify-between gap-[var(--ais-space-base)] min-[880px]:flex-row">
              <div>
                <h1 className="ais-type-page-title m-0">{t.signIn.title}</h1>
                <p className="ais-type-body mx-0 mb-0 mt-[var(--ais-space-tight)] text-muted-foreground">
                  {t.signIn.lead}
                </p>
              </div>

              {/*
                The language switch stays on this screen, and at the top of it.
                Somebody who cannot read the page cannot find a setting inside
                it - and cannot read a label saying "Language" either, which is
                why the globe is beside it.
              */}
              <div className="flex shrink-0 items-center gap-[var(--ais-space-tight)] text-[var(--ais-color-text-faint)]">
                <Globe className="size-[var(--ais-type-body-size)]" aria-hidden="true" />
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
                  {/* Sized by its content: the names are short, and a
                      full-width dropdown beside a heading reads as the main
                      control. */}
                  <SelectTrigger
                    className="min-h-[var(--ais-layout-touch-target)] w-auto"
                    aria-label={t.signIn.languageLabel}
                  >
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
              <p
                className="ais-type-meta m-0 rounded-inner bg-[var(--ais-state-offline-bg)] px-[var(--ais-space-base)] py-[var(--ais-space-tight)] text-[var(--ais-state-offline-ink)]"
                data-state="offline"
                role="status"
              >
                {t.signIn.offline}
              </p>
            ) : null}

            {/*
              Why the sign-in is back (S4-WEB-31). Amber, not red: nothing
              failed and nothing was lost - a session ran its course. Without
              this, a person signed out mid-morning sees the form and assumes
              the console crashed.
            */}
            {sessionEnded ? (
              <div
                className="flex items-start gap-[var(--ais-space-base)] rounded-inner bg-[var(--ais-tint-amber-bg)] px-[var(--ais-space-base)] py-[var(--ais-space-base)] text-[var(--ais-tint-amber-ink)]"
                data-state="session-ended"
                role="status"
              >
                <TimerReset
                  className="mt-0.5 size-[var(--ais-type-body-size)] flex-none"
                  aria-hidden="true"
                />
                <p className="m-0 flex flex-col gap-1">
                  <strong className="ais-type-body font-bold">{t.signIn.sessionEnded}</strong>
                  <span className="ais-type-meta">{t.signIn.sessionEndedLead}</span>
                </p>
              </div>
            ) : null}

            {/*
              Password or a code, chosen before anything is typed. It was a
              text link under the form; half the staff of an Indian school have
              no school email address, and the way in that is theirs was the
              small print beneath the way in that is not.
            */}
            <div
              className="grid grid-cols-2 overflow-hidden rounded-pill border border-border bg-muted"
              role="group"
              aria-label={t.signIn.waysLabel}
            >
              <Button
                variant="ghost"
                className={WAY}
                aria-pressed={mode === 'password'}
                onClick={() => chooseWay('password')}
              >
                {t.signIn.wayPassword}
              </Button>
              <Button
                variant="ghost"
                className={WAY}
                aria-pressed={mode === 'otp'}
                onClick={() => chooseWay('otp')}
              >
                {t.signIn.wayCode}
              </Button>
            </div>

            <form
              className="flex flex-col gap-[var(--ais-space-base)]"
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
                  className={FIELD}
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
                      className={FIELD}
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
                    <span className="relative block">
                      {/* Room for the eye, so a long password does not run
                          under it: exactly one touch target. */}
                      <Input
                        className={cn(FIELD, 'pr-[var(--ais-layout-touch-target)]')}
                        type={reveal ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="current-password"
                        disabled={busy}
                      />
                      <Button
                        variant="ghost"
                        className="absolute inset-y-0 right-0 h-auto w-[var(--ais-layout-touch-target)] rounded-chip px-0 text-[var(--ais-color-text-faint)] hover:bg-transparent [&_svg]:size-[var(--ais-type-body-size)]"
                        onClick={() => setReveal(!reveal)}
                        aria-label={reveal ? t.signIn.hidePassword : t.signIn.showPassword}
                      >
                        {reveal ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                      </Button>
                    </span>
                  </Field>
                </>
              ) : (
                <>
                  <Field label={t.signIn.phone}>
                    <Input
                      className={FIELD}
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
                      <span className="ais-type-meta text-success" role="status">
                        {t.signIn.codeSent}
                      </span>
                      <Input
                        className={cn(FIELD, 'font-mono tracking-label')}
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
              {problem ? <SignInProblem problem={problem} /> : null}

              <Button type="submit" size="lg" disabled={busy} className="w-full">
                {submitLabel}
              </Button>
            </form>

            <section className="flex flex-col gap-[var(--ais-space-tight)] border-t border-border pt-[var(--ais-space-loose)]">
              <h2 className="ais-type-section-label m-0 text-[var(--ais-color-text-faint)]">
                {t.signIn.ssoTitle}
              </h2>
              <div className="flex gap-[var(--ais-space-tight)]">
                {/*
                  Present and disabled, not hidden. A school that was promised
                  Google sign-in should see that we know it is missing rather
                  than wonder whether they were sold something else.
                */}
                <Button variant="secondary" disabled className="flex-1">
                  Google
                </Button>
                <Button variant="secondary" disabled className="flex-1">
                  Microsoft
                </Button>
              </div>
              <p className="ais-type-meta m-0 text-muted-foreground">{t.signIn.ssoNotReady}</p>
            </section>
          </main>
        </motion.div>

        {/*
          Under the slab rather than inside the ink panel, because it is the
          one line here that somebody on a phone must still be able to read -
          and the panel's three sentences are the part that gets out of the
          way at that width.
        */}
        <p className="ais-type-meta m-0 text-center text-muted-foreground">{t.signIn.help}</p>
      </div>
    </div>
  );
}

/**
 * What went wrong, beside the button that caused it.
 *
 * Three sentences arrive here and they are not the same fact: details that do
 * not go together, an API that did not answer, and a login that works and
 * opens nothing. The first two are the error state; the third is the
 * no-permission state and is tinted as one, because grey-blue is the colour
 * this product uses for a door rather than a mistake. Its own component so a
 * test can render both tones without driving a form.
 */
export function SignInProblem({ problem }: { problem: Problem }) {
  return (
    <p
      className={cn(
        'ais-type-body m-0 rounded-inner px-[var(--ais-space-base)] py-[var(--ais-space-tight)]',
        problem.tone === 'error'
          ? 'bg-[var(--ais-state-error-bg)] text-[var(--ais-state-error-ink)]'
          : 'bg-[var(--ais-state-no-permission-bg)] text-[var(--ais-state-no-permission-ink)]',
      )}
      data-state={problem.tone === 'error' ? 'error' : 'no-permission'}
      role="alert"
    >
      {problem.text}
    </p>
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
