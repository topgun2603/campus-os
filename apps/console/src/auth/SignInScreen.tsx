import { useCallback, useEffect, useState } from 'react';
import { TwoFactorStep, twoFactorAsked, type TokenPair, type TwoFactorChallenge } from './TwoFactorStep.js';
import { motion } from 'framer-motion';
import {
  BarChart3,
  BookOpen,
  Building2,
  Eye,
  EyeOff,
  Globe,
  GraduationCap,
  Lock,
  LogIn,
  Mail,
  Phone,
  PhoneCall,
  ShieldCheck,
  Sparkles,
  TimerReset,
  Users,
  Zap,
} from 'lucide-react';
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
import { baseUrl, forgetSchool, setSession, storedSlug } from './session.js';
import { outcomeFor } from './outcome.js';
import type { Step } from './outcome.js';
import { phoneForSignIn } from './phone.js';
import { LOCALES, LOCALE_NAMES, stringsFor, storeLocale } from '../i18n/strings.js';
import type { Locale } from '../i18n/strings.js';
import { cn } from '../lib/cn.js';
import { BRAND_NAME, CampusLogo } from './CampusMark.js';
import { googleIdToken } from './firebase.js';
import { here, isPlatformSlug, platformAddress } from './portal.js';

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
 * S1-WEB-31 made the page say something before the form does: what this is,
 * in three sentences a school can check us against. S4-WEB-30 keeps those and
 * gives the page a place to stand. The owner chose "Diwali night" from twelve
 * mockups: the whole page is the ink surface - which every accent palette
 * repaints, so a school that chose teal meets a teal night - with a rangoli
 * glowing in the left half, the greeting in English, Tamil and Hindi on the
 * right, and the form on a white card under it. The greeting never sits on the
 * rangoli; the first cut put it there and the owner sent it back.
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
 * A night rather than a colour (S4-WEB-30). The ink, lifted towards white
 * where the rangoli sits and deepened towards black at the far corner, so the
 * rangoli has light to glow in. Both mixes start from the ink token, so an
 * accent palette repaints the whole night and nobody wrote navy down. oklab
 * rather than srgb for the mix, because srgb mixes through a muddy grey.
 *
 * Exported because main.tsx's resuming and context-failed screens stand on the
 * same page: a white card on the same night.
 */
const SIGNIN_PAGE =
  'relative isolate flex min-h-screen flex-col overflow-hidden bg-[#0B1B3B] ' +
  'bg-[image:radial-gradient(circle_at_70%_20%,#1B3A8A_0%,transparent_45%),linear-gradient(120deg,#0B1B3B_0%,#0A1638_55%,#081233_100%)]';

/*
 * The mobile minimum, on every field. The shadcn input is 36px tall, which is
 * right beside a table and wrong under a thumb.
 */
const FIELD = 'min-h-[var(--cos-layout-touch-target)]';

/** One of the two ways in. Pressed is the selected pill, not a filled button. */
const WAY =
  'min-h-11 gap-2 rounded-full text-[13px] font-semibold text-[#0A66FF] hover:bg-white/60 ' +
  'aria-pressed:bg-[linear-gradient(90deg,#0647D9,#0A66FF)] aria-pressed:text-white aria-pressed:shadow-[0_8px_18px_-8px_#0A66FF]';

/*
 * Resuming, and a context that would not load: the half-second before the
 * console appears and the rare morning it does not. A plain centred card - the
 * slab belongs to the form, and a skeleton inside a two-column identity panel
 * is a loading state pretending to be a page.
 */
const SIGNIN_CARD =
  'flex w-full max-w-[380px] flex-col gap-[var(--cos-space-base)] rounded-card ' +
  'border border-border bg-card p-[var(--cos-space-section)] shadow-raised';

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
  const [remember, setRemember] = useState(true);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [twoFactor, setTwoFactor] = useState<TwoFactorChallenge | null>(null);
  const offline = useOffline();

  const fail = (text: string) => setProblem({ tone: 'error', text });

  /*
   * The platform code is the team's, and the team has its own address
   * (S4-PLT-53). Refused before anything is sent, on every way in, so neither
   * audience meets the other's page.
   */
  const elsewhere = (): boolean => {
    if (!isPlatformSlug(slug)) return false;
    const at = here();
    setProblem({ tone: 'noPermission', text: t.signIn.platformElsewhere(at ? platformAddress(at) : 'campus-admin.lurasoftwaresolutions.com') });
    return true;
  };

  /**
   * Hand a response to `outcomeFor` and do what it says.
   *
   * Every status the API can answer with is decided in one pure function, so
   * that "a wrong password, an unreachable API and an unknown school are three
   * different sentences" is a thing with a test rather than a thing spread
   * across three handlers.
   */
  const settle = async (step: Step, response: Response) => {
    const asked = await twoFactorAsked(response);
    if (asked) return setTwoFactor(asked);
    const outcome = outcomeFor(step, response.status, t);
    if (outcome.kind === 'problem') return setProblem({ tone: outcome.tone, text: outcome.text });
    if (outcome.kind === 'sent') return setSent(true);
    await finish(response);
  };

  const post = useCallback(
    async (path: string, body: unknown): Promise<Response | null> => {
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
        setProblem({ tone: 'error', text: t.signIn.unreachable });
        return null;
      }
    },
    [t],
  );

  const finish = async (response: Response) => signedIn((await response.json()) as TokenPair);

  const signedIn = (pair: TokenPair) => {
    setSession(
      {
        accessToken: pair.accessToken,
        expiresIn: pair.expiresIn,
        tenantSlug: slug.trim(),
      },
      pair.refreshToken,
    );
    if (!remember) forgetSchool();
    onSignedIn();
  };

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!slug.trim()) return fail(t.signIn.needSchool);
    if (elsewhere()) return;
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
    if (elsewhere()) return;
    if (!phone.trim()) return fail(t.signIn.needPhone);
    // As the API takes it: 75388 91944 is +917538891944 (S4-WEB-132).
    const number = phoneForSignIn(phone);
    if (!number) return fail(t.signIn.badPhone);
    setBusy(true);
    setProblem(null);
    const response = await post('/v1/auth/otp/request', {
      tenantSlug: slug.trim(),
      phone: number,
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
    if (elsewhere()) return;
    setBusy(true);
    setProblem(null);
    const response = await post('/v1/auth/otp/verify', {
      tenantSlug: slug.trim(),
      phone: phoneForSignIn(phone) ?? phone.trim(),
      code: code.trim(),
    });
    setBusy(false);
    if (!response) return;
    await settle('verify', response);
  };

  /*
   * Google, through Firebase (ADR-0030): Google proves the account, the API
   * decides whether its verified email is one of this school's people.
   */
  const signInWithGoogle = async () => {
    if (!slug.trim()) return fail(t.signIn.needSchool);
    if (elsewhere()) return;
    setProblem(null);
    let idToken: string | null;
    try {
      idToken = await googleIdToken();
    } catch {
      return fail(t.signIn.googleFailed);
    }
    if (!idToken) return;
    setBusy(true);
    const response = await post('/v1/auth/firebase', { tenantSlug: slug.trim(), idToken });
    setBusy(false);
    if (!response) return;
    const asked = await twoFactorAsked(response);
    if (asked) return setTwoFactor(asked);
    if (response.status === 401) return fail(t.signIn.googleNotHere);
    await settle('password', response);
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

  const features = [
    { Icon: GraduationCap, tile: 'from-[#A855F7] to-[#6D28D9]', ...t.signIn.features.students },
    { Icon: BookOpen, tile: 'from-[#22C55E] to-[#15803D]', ...t.signIn.features.academics },
    { Icon: BarChart3, tile: 'from-[#F59E0B] to-[#C2410C]', ...t.signIn.features.reports },
    { Icon: Sparkles, tile: 'from-[#38BDF8] to-[#0A66FF]', ...t.signIn.features.ai },
  ];
  const points = [
    { Icon: ShieldCheck, ...t.signIn.points.one },
    { Icon: Zap, ...t.signIn.points.two },
    { Icon: Users, ...t.signIn.points.three },
  ];

  return (
    <div className={SIGNIN_PAGE}>
      {/*
        The owner's Campus OS login (docs/design/campus-os/login.png): the
        students at their laptop on the left, fading into the night; the
        welcome and four things the platform does in the middle; the white
        card on the right; three promises along the foot. From 1080px. Under
        it, the logo, the welcome and the card, because on a phone the form
        is what somebody came for.
      */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 hidden w-[40%] min-[1080px]:block"
      >
        <picture>
          <source srcSet="/images/campus-students.webp" type="image/webp" />
          <img
            src="/images/campus-students.jpg"
            alt=""
            className="size-full object-cover object-[30%_40%] [mask-image:linear-gradient(to_right,black_55%,transparent)]"
          />
        </picture>
      </div>
      {/* The wave under the card's foot, as the design draws it. */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 hidden h-[260px] w-[60%] min-[1080px]:block"
        viewBox="0 0 1000 260"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="campus-wave" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#0647D9" stopOpacity="0" />
            <stop offset="0.5" stopColor="#0647D9" stopOpacity="0.85" />
            <stop offset="1" stopColor="#3BA7FF" />
          </linearGradient>
        </defs>
        <path d="M0 210 C 250 170, 420 250, 650 150 S 900 40, 1000 60 L1000 260 L0 260 Z" fill="url(#campus-wave)" />
        <path d="M0 230 C 260 200, 450 260, 700 190 S 920 110, 1000 120 L1000 260 L0 260 Z" fill="#0A66FF" opacity="0.55" />
      </svg>

      <div className="relative z-10 mx-auto grid w-full max-w-[460px] flex-1 grid-cols-[minmax(0,1fr)] items-center gap-[var(--cos-space-loose)] px-[var(--cos-space-base)] py-[var(--cos-space-loose)] min-[1080px]:max-w-[1500px] min-[1080px]:grid-cols-[minmax(0,0.62fr)_minmax(0,0.78fr)_460px] min-[1080px]:gap-10 min-[1080px]:px-10">
        <div aria-hidden="true" className="hidden min-[1080px]:block" />

        <div className="flex min-w-0 flex-col gap-6 text-white">
          <CampusLogo onDark size="lg" />
          <div>
            <p className="m-0 font-display text-[clamp(30px,3.6vw,52px)] font-extrabold leading-[1.05] tracking-tight">
              {t.signIn.welcomeTo}
              <br />
              <span className="bg-[linear-gradient(90deg,#3BE3FF,#00D4FF_45%,#0A66FF)] bg-clip-text text-transparent">
                {BRAND_NAME}
              </span>
            </p>
            <span aria-hidden="true" className="mt-4 block h-1 w-12 rounded-full bg-[#00D4FF]" />
            <p className="mb-0 mt-4 max-w-[30rem] text-[17px] leading-relaxed text-white/85">{t.signIn.pitch}</p>
          </div>
          <ul className="m-0 hidden list-none flex-col gap-3 p-0 min-[1080px]:flex min-[1080px]:max-w-[480px]">
            {features.map(({ Icon, tile, title, text }) => (
              <li
                key={title}
                className="flex items-center gap-4 rounded-2xl border border-white/10 bg-[#111F44]/80 px-4 py-3 shadow-[0_10px_30px_-12px_rgb(0_0_0/0.6)] backdrop-blur-sm"
              >
                <span className={cn('flex size-11 flex-none items-center justify-center rounded-xl bg-gradient-to-br text-white', tile)}>
                  <Icon className="size-6" aria-hidden="true" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <strong className="font-display text-[16px] font-bold text-white">{title}</strong>
                  <span className="text-[13px] text-white/75">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <motion.main
          className="flex min-w-0 flex-col gap-3.5 rounded-[28px] bg-white p-6 text-[#0B1B3B] shadow-[0_30px_80px_-20px_rgb(0_0_0/0.6)]"
          initial={{ y: 10 }}
          animate={{ y: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="flex items-start justify-between gap-3">
            <CampusLogo />
            {/*
              The language switch stays on this screen, and at the top of it:
              somebody who cannot read the page cannot find a setting inside
              it. The globe is the label a reader of any language knows.
            */}
            <SelectRoot
              value={locale}
              onValueChange={(next) => {
                storeLocale(next as Locale);
                onLocale(next as Locale);
              }}
            >
              <SelectTrigger
                className="min-h-10 w-auto shrink-0 gap-1.5 rounded-full border-[#E2E8F0] px-3"
                aria-label={t.signIn.languageLabel}
              >
                <Globe className="size-4 text-[#0B1B3B]" aria-hidden="true" />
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
            <h1 className="m-0 font-display text-[30px] font-extrabold tracking-tight">{t.signIn.title}</h1>
            <p className="mx-0 mb-0 mt-1 text-[14px] text-[#475569]">{t.signIn.lead}</p>
          </div>

          {offline ? (
            <p
              className="cos-type-meta m-0 rounded-inner bg-[var(--cos-state-offline-bg)] px-[var(--cos-space-base)] py-[var(--cos-space-tight)] text-[var(--cos-state-offline-ink)]"
              data-state="offline"
              role="status"
            >
              {t.signIn.offline}
            </p>
          ) : null}

          {/* Why the sign-in is back (S4-WEB-31): nothing failed, a session ran its course. */}
          {sessionEnded ? (
            <div
              className="flex items-start gap-[var(--cos-space-base)] rounded-inner bg-[var(--cos-tint-amber-bg)] px-[var(--cos-space-base)] py-[var(--cos-space-base)] text-[var(--cos-tint-amber-ink)]"
              data-state="session-ended"
              role="status"
            >
              <TimerReset className="mt-0.5 size-[var(--cos-type-body-size)] flex-none" aria-hidden="true" />
              <p className="m-0 flex flex-col gap-1">
                <strong className="cos-type-body font-bold">{t.signIn.sessionEnded}</strong>
                <span className="cos-type-meta">{t.signIn.sessionEndedLead}</span>
              </p>
            </div>
          ) : null}

          {/* Password or a code, chosen before anything is typed. */}
          <div className="grid grid-cols-2 gap-1 rounded-full bg-[#F5F9FF] p-1" role="group" aria-label={t.signIn.waysLabel}>
            <Button variant="ghost" className={WAY} aria-pressed={mode === 'password'} onClick={() => chooseWay('password')}>
              <Lock aria-hidden="true" />
              {t.signIn.wayPassword}
            </Button>
            <Button variant="ghost" className={WAY} aria-pressed={mode === 'otp'} onClick={() => chooseWay('otp')}>
              <PhoneCall aria-hidden="true" />
              {t.signIn.wayCode}
            </Button>
          </div>

          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              void (mode === 'password' ? submitPassword(event) : sent ? verifyCode(event) : requestCode(event));
            }}
          >
            <Field label={t.signIn.school}>
              <IconInput icon={Building2}>
                <Input
                  className={FIELD}
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  autoComplete="organization"
                  placeholder="greenwood-public"
                  disabled={busy}
                />
              </IconInput>
            </Field>

            {mode === 'password' ? (
              <>
                <Field label={t.signIn.email}>
                  <IconInput icon={Mail}>
                    <Input
                      className={FIELD}
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="username"
                      placeholder={t.signIn.emailHint}
                      disabled={busy}
                    />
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
                      placeholder={t.signIn.passwordHint}
                      disabled={busy}
                    />
                    <Button
                      variant="ghost"
                      className="absolute inset-y-0 right-0 h-auto w-[var(--cos-layout-touch-target)] rounded-chip px-0 text-[#0B1B3B] hover:bg-transparent [&_svg]:size-5"
                      onClick={() => setReveal(!reveal)}
                      aria-label={reveal ? t.signIn.hidePassword : t.signIn.showPassword}
                    >
                      {reveal ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                    </Button>
                  </IconInput>
                </Field>
              </>
            ) : (
              <>
                <Field label={t.signIn.phone}>
                  <IconInput icon={Phone}>
                    <Input
                      className={FIELD}
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      autoComplete="tel"
                      placeholder="+919876543210"
                      disabled={busy}
                    />
                  </IconInput>
                </Field>
                {sent ? (
                  <Field label={t.signIn.code} hint={t.signIn.codeLate}>
                    <span className="cos-type-meta text-success" role="status">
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

            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Remember me keeps the school's name on this machine for next time; unticked, it is forgotten at sign-in. */}
              <label className="flex cursor-pointer items-center gap-2 text-[14px] text-[#0B1B3B]">
                <input
                  type="checkbox"
                  className="size-[18px] cursor-pointer rounded accent-[#0A66FF]"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                {t.signIn.remember}
              </label>
              <button
                type="button"
                className="text-[14px] font-semibold text-[#0A66FF] hover:underline"
                aria-expanded={forgotOpen}
                onClick={() => setForgotOpen(!forgotOpen)}
              >
                {t.signIn.forgot}
              </button>
            </div>
            {forgotOpen ? (
              <p className="m-0 rounded-xl bg-[#F5F9FF] px-3 py-2 text-[13px] text-[#475569]" role="status">
                {t.signIn.help}
              </p>
            ) : null}

            {problem ? <SignInProblem problem={problem} /> : null}

            <Button
              type="submit"
              size="lg"
              disabled={busy}
              className="min-h-12 w-full rounded-full bg-[linear-gradient(90deg,#0647D9,#0A66FF_50%,#38BDF8)] text-[16px] font-bold text-white shadow-[0_12px_28px_-10px_#0A66FF] hover:opacity-95"
            >
              <LogIn aria-hidden="true" />
              {submitLabel}
            </Button>
          </form>

          <section className="flex flex-col gap-3">
            <h2 className="m-0 flex items-center gap-3 text-[12px] font-bold uppercase tracking-[0.08em] text-[#1E3A8A] before:h-px before:flex-1 before:bg-[#E2E8F0] after:h-px after:flex-1 after:bg-[#E2E8F0]">
              {t.signIn.ssoTitle}
            </h2>
            <Button
              variant="secondary"
              disabled={busy}
              data-action="google"
              onClick={() => void signInWithGoogle()}
              className="min-h-11 rounded-full border border-[#E2E8F0] bg-white text-[13px] text-[#0B1B3B] hover:bg-[#F5F9FF]"
            >
              <GoogleMark />
              {t.signIn.ssoGoogle}
            </Button>
          </section>
            </>
          )}
        </motion.main>
      </div>

      {/* Three promises along the foot, under the photo and the welcome. */}
      <ul className="relative z-10 m-0 hidden w-full list-none grid-cols-3 gap-8 border-t border-white/10 bg-[#081633]/85 px-10 py-5 backdrop-blur-sm min-[1080px]:grid min-[1080px]:pr-[calc(460px+5rem)]">
        {points.map(({ Icon, lead, text }) => (
          <li key={lead} className="flex items-start gap-3 text-white">
            <Icon className="mt-0.5 size-8 flex-none text-[#3BA7FF]" aria-hidden="true" />
            <span className="flex flex-col">
              <strong className="text-[14px] font-bold">{lead.replace(/\.$/, '')}</strong>
              <span className="text-[12px] leading-snug text-white/75">{text}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A field with its icon inside, at the left, as the design has every input. */
export function IconInput({ icon: Icon, children }: { icon: typeof Mail; children: React.ReactNode }) {
  return (
    <span className="relative block [&_input]:rounded-xl [&_input]:border-[#E2E8F0] [&_input]:pl-11">
      <Icon className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-5 -translate-y-1/2 text-[#334155]" aria-hidden="true" />
      {children}
    </span>
  );
}

export function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
      <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 6.6 2.3 2.3 6.6 2.3 12s4.3 9.7 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.6H12Z" />
      <path fill="#34A853" d="M3.4 7.5 6.6 9.9C7.4 7.6 9.5 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 8.2 2.3 5 4.4 3.4 7.5Z" opacity="0" />
      <path fill="#FBBC05" d="M2.3 12c0 1.6.4 3.1 1.1 4.5l3.3-2.6c-.2-.6-.3-1.2-.3-1.9s.1-1.3.3-1.9L3.4 7.5C2.7 8.9 2.3 10.4 2.3 12Z" />
      <path fill="#4285F4" d="M21.1 10.6H12v3.5h5.5c-.3 1.4-1.1 2.5-2.3 3.2l3.2 2.5c1.9-1.8 3-4.4 3-7.6 0-.6-.1-1.1-.3-1.6Z" />
      <path fill="#34A853" d="M12 21.7c2.6 0 4.8-.9 6.4-2.4l-3.2-2.5c-.9.6-2 1-3.2 1-2.5 0-4.6-1.7-5.4-4l-3.3 2.6c1.6 3.1 4.9 5.3 8.7 5.3Z" />
    </svg>
  );
}

export function SignInProblem({ problem }: { problem: Problem }) {
  return (
    <p
      className={cn(
        'cos-type-body m-0 rounded-inner px-[var(--cos-space-base)] py-[var(--cos-space-tight)]',
        problem.tone === 'error'
          ? 'bg-[var(--cos-state-error-bg)] text-[var(--cos-state-error-ink)]'
          : 'bg-[var(--cos-state-no-permission-bg)] text-[var(--cos-state-no-permission-ink)]',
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
export function useOffline(): boolean {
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
