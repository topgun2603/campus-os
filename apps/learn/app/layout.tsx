import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { Clapperboard, Compass, GraduationCap, LayoutDashboard, Search } from 'lucide-react';
import { learnStrings } from '../src/learning/strings';
import { tokens } from '@campus-os/tokens';
import { LOCALES, languageName } from '../src/i18n';
import { siteName, siteOrigin } from '../src/site';
import { brandCss, showsMarketplace } from '../src/brand';
import { Button } from '../src/ui/button';
import { Input } from '../src/ui/input';
import { QueryProvider } from '../src/data/query-provider';
import { MotionProvider, OfflineBanner } from '../src/ui/motion';
import { Logo } from '../src/ui/parts';
import { Avatar } from '../src/auth/account';
import { SignOutButton } from '../src/auth/flows';
import { requestBrand } from './brand';
import { currentWho } from './session';
import { requestStrings } from './strings';
import './globals.css';

/**
 * The marketplace shell: header with search, footer with the language
 * switch, the offline banner, and the one MotionConfig every animation runs
 * under (reduced motion honoured once, here).
 */
export async function generateMetadata(): Promise<Metadata> {
  // A white-label host carries its customer's name (S4-PUB-24).
  const [{ t }, brand] = await Promise.all([requestStrings(), requestBrand()]);
  const name = brand?.name ?? siteName();
  return {
    metadataBase: siteOrigin(),
    title: { default: `${name} - ${t.tagline}`, template: `%s | ${name}` },
    description: t.heroBody,
    applicationName: name,
    openGraph: { type: 'website', siteName: name, locale: 'en_IN' },
    twitter: { card: 'summary_large_image' },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Light, always (ADR-0023): one theme colour, the header's own white.
  colorScheme: 'light',
  themeColor: tokens.brand.learn.card,
};

const footerLink = 'transition-colors hover:text-white';

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [{ locale, t }, who, brand] = await Promise.all([requestStrings(), currentWho(), requestBrand()]);
  const name = brand?.name ?? siteName();
  // Shorts and teaching on the marketplace are the marketplace's: a brand that
  // lists only its own courses does not offer them.
  const marketplace = showsMarketplace(brand);
  return (
    // data-theme="light" pins the light tokens whatever the OS prefers; a
    // future toggle sets "dark" here and nothing else changes.
    <html lang={locale} data-theme="light">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Noto+Sans+Tamil:wght@400;600;700&family=Noto+Sans+Devanagari:wght@400;600;700&display=swap"
        />
        {/* Entrance animations start hidden; without JavaScript they never run. */}
        <noscript>
          <style>{'.rv{opacity:1!important;transform:none!important}'}</style>
        </noscript>
        {/* A white-label host's colours over the learn brand's (S4-PUB-24). */}
        {brand ? <style data-brand="">{brandCss(brand)}</style> : null}
      </head>
      <body className="min-h-dvh">
        <QueryProvider>
        <MotionProvider>
          <a className="absolute -top-16 left-3 z-[60] rounded-button bg-cta px-4 py-2.5 font-bold text-cta-foreground focus:top-3" href="#main">
            {t.skip}
          </a>
          <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-xl backdrop-saturate-150">
            <div className="page-wrap flex flex-wrap items-center gap-x-6 gap-y-3 py-3 md:flex-nowrap">
              <a href="/" className="rounded-xl" aria-label={`${name} - ${t.home}`}>
                <Logo name={name} logoUrl={brand?.logoUrl ?? null} learn={!brand} />
              </a>
              <form action="/search" method="get" role="search" className="relative order-last w-full md:order-none md:max-w-xl md:flex-1">
                <label htmlFor="top-q" className="sr-only">
                  {t.searchHint}
                </label>
                <Search className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  id="top-q"
                  name="q"
                  type="search"
                  placeholder={t.searchHint}
                  autoComplete="off"
                  enterKeyHint="search"
                  maxLength={100}
                  className="bg-muted pl-11 focus-visible:bg-card"
                />
              </form>
              <nav className="ml-auto flex items-center gap-1.5" aria-label={t.account}>
                <Button asChild variant="ghost" className="max-lg:hidden">
                  <a href="/search">
                    <Compass aria-hidden="true" /> {t.browse}
                  </a>
                </Button>
                {marketplace ? (
                  <Button asChild variant="ghost" className="max-md:hidden">
                    <a href="/shorts">
                      <Clapperboard aria-hidden="true" /> {t.shortsNav}
                    </a>
                  </Button>
                ) : null}
                {who?.kind === 'teacher' ? (
                  <Button asChild variant="ghost" className="max-sm:hidden">
                    <a href="/studio">
                      <LayoutDashboard aria-hidden="true" /> {t.studio}
                    </a>
                  </Button>
                ) : who || !marketplace ? null : (
                  <Button asChild variant="ghost" className="max-lg:hidden">
                    <a href="/teach">
                      <GraduationCap aria-hidden="true" /> {t.teachOnLearn}
                    </a>
                  </Button>
                )}
                {who ? (
                  <>
                    {who.kind === 'learner' ? (
                      <Button asChild variant="ghost" className="max-md:w-11 max-md:px-0">
                        <a href="/my-learning" aria-label={learnStrings(locale).myLearning}>
                          <GraduationCap aria-hidden="true" /> <span className="max-md:hidden">{learnStrings(locale).myLearning}</span>
                        </a>
                      </Button>
                    ) : null}
                    <Button asChild variant="ghost" className="gap-2.5 pl-2">
                      <a href={who.kind === 'teacher' ? '/studio' : '/welcome'} aria-label={`${t.account}: ${who.name}`}>
                        <Avatar name={who.name} size="sm" />
                        <span className="max-w-[9rem] truncate max-[400px]:hidden">{who.name || t.account}</span>
                      </a>
                    </Button>
                    <SignOutButton label={t.signOut} className="h-11 px-4 text-[15px]" />
                  </>
                ) : (
                  <>
                    <Button asChild variant="ghost">
                      <a href="/sign-in">{t.signIn}</a>
                    </Button>
                    <Button asChild>
                      <a href="/sign-up">{t.signUp}</a>
                    </Button>
                  </>
                )}
              </nav>
            </div>
          </header>
          <OfflineBanner text={t.offlineBanner} />
          <main id="main" className="min-h-[60vh] overflow-x-clip pb-20">
            {children}
          </main>
          <footer className="bg-ink text-white/75">
            <div className="page-wrap grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_1fr_1fr]">
              <div className="max-w-sm">
                <Logo name={name} logoUrl={brand?.logoUrl ?? null} learn={!brand} onDark />
                <p className="mt-4 text-sm leading-relaxed">{marketplace ? t.footerAbout : t.footerAboutBrand(name)}</p>
              </div>
              <nav aria-label={t.footerExplore}>
                <p className="mb-4 text-xs font-bold uppercase tracking-wider text-white">{t.footerExplore}</p>
                <ul className="space-y-2.5 text-sm">
                  <li>
                    <a className={footerLink} href="/search">
                      {t.allCourses}
                    </a>
                  </li>
                  {marketplace ? (
                    <li>
                      <a className={footerLink} href="/shorts">
                        {t.shortsNav}
                      </a>
                    </li>
                  ) : null}
                  <li>
                    <a className={footerLink} href="/search?sort=newest">
                      {t.newest}
                    </a>
                  </li>
                  <li>
                    <a className={footerLink} href="/search?price=free">
                      {t.priceFree}
                    </a>
                  </li>
                  {marketplace ? (
                    <li>
                      <a className={footerLink} href="/teach">
                        {t.teachOnLearn}
                      </a>
                    </li>
                  ) : null}
                </ul>
              </nav>
              <nav aria-label={t.footerLanguage}>
                <p className="mb-4 text-xs font-bold uppercase tracking-wider text-white">{t.footerLanguage}</p>
                <ul className="space-y-2.5 text-sm">
                  {LOCALES.map((l) => (
                    <li key={l}>
                      <a
                        className={`${footerLink} aria-[current=true]:font-bold aria-[current=true]:text-cta`}
                        href={`/lang?to=${l}`}
                        hrefLang={l}
                        lang={l}
                        aria-current={l === locale ? 'true' : undefined}
                        rel="nofollow"
                      >
                        {languageName(l)}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
            <div className="border-t border-white/10">
              <p className="page-wrap py-6 text-xs text-white/60">
                &copy; {new Date().getFullYear()} {name}
              </p>
            </div>
          </footer>
        </MotionProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
