import { StrictMode, useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig, motion } from 'framer-motion';
import { RouterProvider } from '@tanstack/react-router';
import { makeRouter } from './app/router.js';
import { TenantProvider, termKey, useHeaderTerms } from './shell/tenant-context.js';
import { ModulesProvider } from './shell/modules-context.js';
import { AccentProvider, AccentScope } from './shell/accent.js';
import { ThemeProvider } from './shell/theme.js';
import { SIGNIN_CARD, SIGNIN_PAGE, SignInScreen } from './auth/SignInScreen.js';
import { PlatformSignInScreen } from './auth/PlatformSignInScreen.js';
import { isPlatformHost, schoolsAddress } from './auth/portal.js';
import { couldResume, ensureSession, onSessionEnded, signOut } from './auth/session.js';
import { loadContext } from './auth/context.js';
import type { LoadedContext } from './auth/context.js';
import { storeLocale, storedLocale } from './i18n/strings.js';
import type { Locale } from './i18n/strings.js';
import { LanguageProvider, useStrings } from './i18n/context.js';
import { AppLoader } from './shell/AppLoader.js';
import { Button } from './ui/button.js';
import { ErrorArt } from './ui/screen.js';
/*
 * theme.css first, and it is not optional.
 *
 * It carries the @theme block that gives Tailwind its utility names -
 * bg-card, rounded-card, text-foreground - by pointing each one at a design
 * token. Without this import Tailwind generates none of those classes, every
 * component under src/ui renders with no colour and no radius, and nothing
 * anywhere reports an error: a class that was never generated is a class the
 * browser silently ignores.
 *
 * That is exactly what happened between S1-WEB-25 and S1-WEB-29. The layer
 * shipped, looked adopted, and was wired to nothing.
 */
import './theme.css';
import './styles.css';
import './gallery.css';
import './app/routes.css';
import './staff/hr.css';
import './attendance/register.css';

/**
 * The console.
 *
 * Three states before any screen renders: signed out, resuming, and signed in.
 * The middle one is why `couldResume` exists - showing the sign-in form for
 * half a second on every reload, to somebody who is already signed in, is the
 * flicker that teaches people the software logs them out at random.
 */
function App() {
  const [locale, setLocale] = useState<Locale>(() => storedLocale());

  /*
   * The language wraps everything, signed in or not.
   *
   * It is chosen on the sign-in screen and changed again from the header, and
   * the console behind it has to be in whichever was picked. A provider inside
   * SignedIn would have left the sign-in screen and the resuming state
   * speaking a different language from the rest of the product.
   */
  return (
    <LanguageProvider
      locale={locale}
      setLocale={(next) => {
        storeLocale(next);
        setLocale(next);
      }}
    >
      <Console locale={locale} onLocale={setLocale} />
    </LanguageProvider>
  );
}

/** Opened through the platform team's address rather than the schools'. */
const PLATFORM = isPlatformHost(window.location.hostname);

function Console({
  locale,
  onLocale,
}: {
  locale: Locale;
  onLocale: (locale: Locale) => void;
}) {
  const [context, setContext] = useState<LoadedContext | null>(null);
  const [resuming, setResuming] = useState(() => couldResume());
  const [failed, setFailed] = useState(false);
  // Signed in, and the console's context on its way.
  const [opening, setOpening] = useState(false);
  // The session ran out while somebody was working (S4-WEB-31). The sign-in
  // says so, and the address bar still holds the screen they were on, so
  // signing in again puts them back on it.
  const [ended, setEnded] = useState(false);

  useEffect(
    () =>
      onSessionEnded(() => {
        setContext(null);
        setEnded(true);
      }),
    [],
  );

  const load = useCallback(() => {
    setEnded(false);
    setFailed(false);
    setOpening(true);
    loadContext()
      .then(setContext)
      .catch(() => setFailed(true))
      .finally(() => {
        setResuming(false);
        setOpening(false);
      });
  }, []);

  useEffect(() => {
    if (!couldResume()) return;
    void ensureSession().then((session) => {
      if (session) load();
      else setResuming(false);
    });
  }, [load]);

  if (context) {
    return (
      <SignedIn
        context={context}
        onSignOut={() => {
          void signOut().then(() => setContext(null));
        }}
        onReload={load}
      />
    );
  }

  if (resuming) return <Resuming />;
  if (opening) return <Opening platform={PLATFORM} />;

  if (failed) {
    // A token that works and a context that does not is our fault, not theirs.
    // Signing them out here would hide our failure behind a login box and cost
    // them their password.
    return (
      <ContextFailed onRetry={load} />
    );
  }

  // The platform team's own address shows its own sign-in (S4-PLT-53).
  if (PLATFORM) {
    return <PlatformSignInScreen onSignedIn={load} locale={locale} schoolsHref={schoolsAddress(window.location)} sessionEnded={ended} />;
  }

  return (
    <SignInScreen onSignedIn={load} locale={locale} onLocale={onLocale} sessionEnded={ended} />
  );
}

/*
 * Centred on the night, and drawn with the same art as every other error
 * state: SIGNIN_PAGE is a column for the two-panel sign-in, so on its own it
 * left this card pinned to the top-left corner.
 */
function ContextFailed({ onRetry }: { onRetry: () => void }) {
  const t = useStrings();
  return (
    <div className={`${SIGNIN_PAGE} items-center justify-center p-[var(--cos-space-loose)]`}>
      <motion.main
        role="alert"
        className={`${SIGNIN_CARD} items-center text-center`}
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
        <ErrorArt />
        <h1 className="cos-type-page-title m-0 text-balance">{t.signIn.contextFailed}</h1>
        <p className="cos-type-body m-0 text-muted-foreground">{t.signIn.contextFailedLead}</p>
        <Button className="mt-[var(--cos-space-tight)] min-h-[var(--cos-layout-touch-target)] w-full" onClick={onRetry}>
          {t.signIn.tryAgain}
        </Button>
      </motion.main>
    </div>
  );
}

function Resuming() {
  const t = useStrings();
  return <AppLoader label={t.signIn.resuming} />;
}

function Opening({ platform }: { platform: boolean }) {
  const t = useStrings();
  return <AppLoader label={platform ? t.signIn.platform.opening : t.signIn.opening} />;
}

function SignedIn({
  context,
  onSignOut,
  onReload,
}: {
  context: LoadedContext;
  onSignOut: () => void;
  onReload: () => void;
}) {
  const router = useMemo(() => makeRouter(), []);
  const [branchId, setBranchId] = useState<string | null>(null);
  // The header's year, which every year picker shares (S4-WEB-131).
  // Remembered across a reload, per school and person (S4-WEB-141).
  const header = useHeaderTerms(context.base.terms, termKey(context.base.school.id, context.base.user.id));

  const value = {
    ...context.base,
    ...header,
    branch: context.base.branches.find((b) => b.id === branchId) ?? null,
    setBranch: setBranchId,
  };

  return (
    <TenantProvider value={value}>
      {/* Whose colour theme: the school's, unless this person chose their own. */}
      <AccentScope school={context.base.school.slug} user={context.base.user.id} />
      <ModulesProvider value={{ modules: context.modules, claudeAddon: context.claudeAddon, signOut: onSignOut, reload: onReload }}>
        <RouterProvider router={router} />
      </ModulesProvider>
    </TenantProvider>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('No #root element. index.html and main.tsx disagree.');

createRoot(root).render(
  <StrictMode>
    {/*
      The single place prefers-reduced-motion is honoured. "user" means Framer
      Motion reads the operating system setting and drops transforms for
      anybody who has asked for less movement - so no component has to
      remember, and none of them can forget.
    */}
    <MotionConfig reducedMotion="user">
      {/*
        Above App rather than inside it, so the switch survives signing out:
        the theme belongs to the person at the machine, not to the session.
        index.html has already put the attribute on <html> before this runs -
        this provider owns changing it, not applying it the first time.
      */}
      <ThemeProvider>
        {/*
          The accent sits inside the theme, and outside App for the same
          reason the theme does: it survives signing out. It is the school's
          colour rather than the reader's, so a clerk signing out and a
          teacher signing in should meet the same product.
        */}
        <AccentProvider>
          <App />
        </AccentProvider>
      </ThemeProvider>
    </MotionConfig>
  </StrictMode>,
);



