import { useState } from 'react';
import { motion } from 'framer-motion';
import { Building2, Eye, EyeOff, Lock, LogIn, Mail, ShieldCheck, Wallet } from 'lucide-react';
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
 * reader: the team is a handful of people who sign in with an email. So the
 * school code is fixed to the platform tenant, and the second step every
 * operator owes (S4-PLT-46) runs exactly as on the schools' page.
 *
 * The look is the schools' night in a cooler key: a fixed navy that ignores
 * the console's dark theme (the first cut followed it, and the logo vanished
 * into the card), a network of schools around one hub behind it, and a white
 * card. From a laptop's width a panel beside the card says what the console
 * is for; on a phone it is the logo and the card.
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

/*
 * Light on the card whatever the console's theme: the card is white on a fixed
 * night, so its inputs must not follow a dark theme into dark boxes on white.
 */
const FIELD =
  'min-h-[var(--cos-layout-touch-target)] rounded-xl border-[#E2E8F0] bg-white text-[#0B1B3B] placeholder:text-[#94A3B8] ' +
  'focus-visible:border-[#0A66FF] focus-visible:ring-[#0A66FF]/30';

/** A night of its own, not the theme's: the page reads the same in light and dark. */
const PAGE =
  'relative isolate flex min-h-screen flex-col overflow-hidden bg-[#050B1F] ' +
  'bg-[image:radial-gradient(ellipse_at_15%_10%,#12306E_0%,transparent_50%),radial-gradient(ellipse_at_90%_95%,#0A3A8C_0%,transparent_45%),linear-gradient(160deg,#071232_0%,#050B1F_60%,#040818_100%)]';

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

  const features = [
    { Icon: Building2, tile: 'from-[#38BDF8] to-[#0A66FF]', ...p.features.schools },
    { Icon: Wallet, tile: 'from-[#34D399] to-[#059669]', ...p.features.money },
    { Icon: ShieldCheck, tile: 'from-[#A78BFA] to-[#6D28D9]', ...p.features.safety },
  ];

  return (
    <div className={PAGE} data-portal="platform">
      <Backdrop />

      <div className="relative z-10 mx-auto grid w-full max-w-[1180px] flex-1 grid-cols-[minmax(0,1fr)] items-center gap-8 px-[var(--cos-space-base)] py-[var(--cos-space-loose)] min-[1024px]:grid-cols-[minmax(0,1fr)_420px] min-[1024px]:gap-16 min-[1024px]:px-10">
        <div className="flex min-w-0 flex-col gap-6 text-white">
          <CampusLogo onDark size="lg" />
          <div className="hidden flex-col gap-6 min-[1024px]:flex">
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-[12px] font-bold uppercase tracking-[0.14em] text-[#7DD3FC] backdrop-blur">
              <span className="size-1.5 rounded-full bg-[#38BDF8] shadow-[0_0_10px_#38BDF8]" />
              {p.eyebrow}
            </span>
            <p className="m-0 font-display text-[clamp(36px,4vw,56px)] font-extrabold leading-[1.04] tracking-tight">
              {p.headline}
              <br />
              <span className="bg-[linear-gradient(90deg,#7DD3FC,#38BDF8_40%,#0A66FF)] bg-clip-text text-transparent">{p.headlineAccent}</span>
            </p>
            <p className="m-0 max-w-[30rem] text-[17px] leading-relaxed text-white/75">{p.pitch}</p>
            <ul className="m-0 flex max-w-[460px] list-none flex-col gap-3 p-0">
              {features.map(({ Icon, tile, title, text }) => (
                <li key={title} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 backdrop-blur-sm">
                  <span className={cn('flex size-10 flex-none items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-[0_8px_20px_-8px_rgb(0_0_0/0.6)]', tile)}>
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <strong className="text-[15px] font-bold text-white">{title}</strong>
                    <span className="text-[13px] text-white/65">{text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <motion.main
          className="relative flex min-w-0 flex-col gap-4 rounded-[28px] bg-white p-7 text-[#0B1B3B] shadow-[0_40px_100px_-30px_rgb(2_8_23/0.9),0_0_0_1px_rgb(255_255_255/0.08)]"
          initial={{ y: 14 }}
          animate={{ y: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        >
          <span className="inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full bg-[#EEF4FF] px-3 py-1 text-[12px] font-bold uppercase tracking-[0.08em] text-[#0647D9]" data-part="badge">
            <ShieldCheck className="size-4" aria-hidden="true" />
            {p.badge}
          </span>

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
                <h1 className="m-0 font-display text-[28px] font-extrabold tracking-tight">{p.title}</h1>
                <p className="mx-0 mb-0 mt-1 text-[14px] leading-relaxed text-[#475569]">{p.lead}</p>
              </div>

              {offline ? (
                <p className="cos-type-meta m-0 rounded-inner bg-[var(--cos-state-offline-bg)] px-[var(--cos-space-base)] py-[var(--cos-space-tight)] text-[var(--cos-state-offline-ink)]" data-state="offline" role="status">
                  {t.signIn.offline}
                </p>
              ) : null}

              {sessionEnded ? (
                <p className="m-0 rounded-xl bg-[#FFF7E6] px-3 py-2 text-[13px] text-[#8A5300]" data-state="session-ended" role="status">
                  <strong>{t.signIn.sessionEnded}.</strong> {t.signIn.sessionEndedLead}
                </p>
              ) : null}

              <form className="flex flex-col gap-3 [--cos-color-text-secondary:#1E293B]" onSubmit={(event) => void submitPassword(event)}>
                <Field label={t.signIn.email}>
                  <IconInput icon={Mail}>
                    <Input className={FIELD} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" placeholder="you@campusos.in" disabled={busy} data-field="email" />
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
                      className="absolute inset-y-0 right-0 h-auto w-[var(--cos-layout-touch-target)] rounded-chip px-0 text-[#334155] hover:bg-transparent [&_svg]:size-5"
                      onClick={() => setReveal(!reveal)}
                      aria-label={reveal ? t.signIn.hidePassword : t.signIn.showPassword}
                    >
                      {reveal ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                    </Button>
                  </IconInput>
                </Field>

                <button type="button" className="self-end text-[14px] font-semibold text-[#0A66FF] hover:underline" aria-expanded={forgotOpen} onClick={() => setForgotOpen(!forgotOpen)}>
                  {t.signIn.forgot}
                </button>
                {forgotOpen ? (
                  <p className="m-0 rounded-xl bg-[#F5F9FF] px-3 py-2 text-[13px] text-[#475569]" role="status">
                    {p.help}
                  </p>
                ) : null}

                {problem ? <SignInProblem problem={problem} /> : null}

                <Button
                  type="submit"
                  size="lg"
                  disabled={busy}
                  className="min-h-12 w-full rounded-full bg-[linear-gradient(90deg,#0647D9,#0A66FF_50%,#38BDF8)] text-[16px] font-bold text-white shadow-[0_12px_28px_-10px_#0A66FF] hover:opacity-95"
                  data-action="sign-in"
                >
                  <LogIn aria-hidden="true" />
                  {busy ? t.signIn.signingIn : t.signIn.signIn}
                </Button>
              </form>

              <div className="flex items-center gap-3 text-[12px] font-bold uppercase tracking-[0.08em] text-[#94A3B8] before:h-px before:flex-1 before:bg-[#E2E8F0] after:h-px after:flex-1 after:bg-[#E2E8F0]" aria-hidden="true">
                {p.or}
              </div>
              <Button
                variant="secondary"
                disabled={busy}
                data-action="google"
                onClick={() => void signInWithGoogle()}
                className="min-h-11 rounded-full border border-[#E2E8F0] bg-white text-[14px] text-[#0B1B3B] hover:bg-[#F5F9FF]"
              >
                <GoogleMark />
                {t.signIn.ssoGoogle}
              </Button>

              <p className="m-0 border-t border-[#E2E8F0] pt-4 text-center text-[14px] text-[#475569]">
                {p.schoolStaff}{' '}
                <a className="font-semibold text-[#0A66FF] hover:underline" href={schoolsHref} data-action="schools">
                  {p.schoolStaffLink}
                </a>
              </p>
            </>
          )}
        </motion.main>
      </div>

      <p className="relative z-10 m-0 flex items-center justify-center gap-2 px-[var(--cos-space-base)] pb-6 text-center text-[12px] text-white/50">
        <Lock className="size-3.5 flex-none" aria-hidden="true" />
        {p.restricted}
      </p>
    </div>
  );
}

/*
 * The schools the team looks after, as a network around one hub: a faint grid,
 * two glows, and nodes joined to the centre with a pulse travelling each line.
 * Decoration only - hidden from readers, and still when motion is reduced
 * (MotionConfig in main.tsx).
 */
const NODES: readonly (readonly [number, number])[] = [
  [140, 120], [330, 70], [520, 160], [90, 330], [250, 470], [470, 420], [610, 300], [380, 610], [150, 600], [600, 560],
];
const HUB = [360, 330] as const;

function Backdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
      <div className="absolute inset-0 bg-[linear-gradient(rgb(255_255_255/0.035)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.035)_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />
      <div className="absolute -left-40 top-1/4 size-[520px] rounded-full bg-[#0A66FF]/20 blur-[120px]" />
      <div className="absolute -right-32 -top-24 size-[440px] rounded-full bg-[#38BDF8]/10 blur-[110px]" />
      <svg className="absolute right-[-4%] top-1/2 hidden h-[820px] w-[820px] -translate-y-1/2 opacity-70 min-[1024px]:block" viewBox="0 0 720 720">
        <defs>
          <radialGradient id="platform-node">
            <stop offset="0" stopColor="#7DD3FC" />
            <stop offset="1" stopColor="#0A66FF" stopOpacity="0" />
          </radialGradient>
        </defs>
        {NODES.map(([x, y], i) => (
          <g key={i}>
            <line x1={HUB[0]} y1={HUB[1]} x2={x} y2={y} stroke="#38BDF8" strokeOpacity="0.14" strokeWidth="1" />
            <motion.circle
              r="2.5"
              fill="#7DD3FC"
              initial={{ cx: HUB[0], cy: HUB[1], opacity: 0 }}
              animate={{ cx: [HUB[0], x], cy: [HUB[1], y], opacity: [0, 1, 0] }}
              transition={{ duration: 3.2, delay: i * 0.45, repeat: Infinity, repeatDelay: 1.6, ease: 'easeInOut' }}
            />
            <circle cx={x} cy={y} r="14" fill="url(#platform-node)" opacity="0.5" />
            <circle cx={x} cy={y} r="3.5" fill="#BAE6FD" />
          </g>
        ))}
        <circle cx={HUB[0]} cy={HUB[1]} r="46" fill="url(#platform-node)" opacity="0.7" />
        <circle cx={HUB[0]} cy={HUB[1]} r="9" fill="#E0F2FE" />
      </svg>
    </div>
  );
}
