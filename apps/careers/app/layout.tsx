import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { Briefcase, FileText, UserRound } from 'lucide-react';
import { tokens } from '@campus-os/tokens';
import { photoSrc } from '../src/careers-api';
import { siteName, siteOrigin } from '../src/site';
import { Button } from '../src/ui/button';
import { QueryProvider } from '../src/data/query-provider';
import { MotionProvider, OfflineBanner } from '../src/ui/motion';
import { Logo } from '../src/ui/parts';
import { SignOutButton } from '../src/auth/sign-in';
import { SignedInProvider } from '../src/candidate/fit';
import { currentWho } from './session';
import './globals.css';

/**
 * The careers shell: a dark header that sits on every page's opening band,
 * the offline banner, the footer, and the one MotionConfig every animation runs under.
 */
export function generateMetadata(): Metadata {
  const name = siteName();
  return {
    metadataBase: siteOrigin(),
    title: { default: `${name} – Teaching and school jobs across India`, template: `%s | ${name}` },
    description:
      'Teaching and school staff jobs at CBSE, ICSE and State-board schools across India. Salaries shown up front. One profile, one tap to apply, and every reply tracked.',
    applicationName: name,
    openGraph: { type: 'website', siteName: name, locale: 'en_IN' },
    twitter: { card: 'summary_large_image' },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Light, always (ADR-0023). The theme colour is the band's, which every page opens with.
  colorScheme: 'light',
  themeColor: tokens.brand.careers.look.heroFrom,
};

const footerLink = 'transition-colors hover:text-white';

export default async function RootLayout({ children }: { children: ReactNode }) {
  const who = await currentWho();
  const name = siteName();
  return (
    <html lang="en-IN" data-theme="light">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght,SOFT@0,9..144,400..700,50;1,9..144,400..700,50&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Noto+Sans+Devanagari:wght@400;600;700&display=swap"
        />
        <noscript>
          <style>{'.rv{opacity:1!important;transform:none!important}'}</style>
        </noscript>
      </head>
      <body className="min-h-dvh">
        <QueryProvider>
          <SignedInProvider signedIn={who !== null}>
          <MotionProvider>
            <a className="absolute -top-16 left-3 z-[60] rounded-button bg-cta px-4 py-2.5 font-bold text-cta-foreground focus:top-3" href="#main">
              Skip to content
            </a>
            <header className="sticky top-0 z-40 border-b border-white/10 bg-[color-mix(in_srgb,var(--hero-from)_82%,transparent)] text-white backdrop-blur-xl backdrop-saturate-150">
              <div className="page-wrap flex h-16 items-center gap-3 sm:gap-6">
                <a href="/" className="rounded-xl" aria-label={`${name} – home`}>
                  <Logo name={name} onDark />
                </a>
                <nav className="ml-2 hidden items-center gap-1 md:flex" aria-label="Main">
                  <a href="/jobs" className="rounded-full px-4 py-2 text-sm font-semibold text-white/80 transition-colors hover:bg-white/10 hover:text-white">
                    Find jobs
                  </a>
                  <a href="/#schools" className="rounded-full px-4 py-2 text-sm font-semibold text-white/80 transition-colors hover:bg-white/10 hover:text-white">
                    Schools hiring
                  </a>
                  <a href="/#how" className="rounded-full px-4 py-2 text-sm font-semibold text-white/80 transition-colors hover:bg-white/10 hover:text-white">
                    How it works
                  </a>
                </nav>
                <nav className="ml-auto flex items-center gap-1.5" aria-label="Your account">
                  <Button asChild variant="ghost" size="sm" className="text-white hover:bg-white/10 hover:text-white md:hidden">
                    <a href="/jobs" aria-label="Find jobs">
                      <Briefcase aria-hidden="true" />
                    </a>
                  </Button>
                  {who ? (
                    <>
                      <Button asChild variant="ghost" size="sm" className="text-white hover:bg-white/10 hover:text-white">
                        <a href="/me/applications" aria-label="My applications">
                          <FileText aria-hidden="true" /> <span className="max-sm:hidden">Applications</span>
                        </a>
                      </Button>
                      <Button asChild variant="ghost" size="sm" className="gap-2 pl-1.5 text-white hover:bg-white/10 hover:text-white">
                        <a href="/me" aria-label={who.name ? `Your profile: ${who.name}` : 'Your profile'}>
                          <span className="grid size-7 place-items-center overflow-hidden rounded-full bg-cta text-xs font-bold text-cta-foreground">
                            {who.photo ? (
                              <img src={photoSrc({ updatedAt: who.photo })} alt="" className="size-full object-cover" />
                            ) : who.name ? (
                              who.name.slice(0, 1).toUpperCase()
                            ) : (
                              <UserRound className="size-4" aria-hidden="true" />
                            )}
                          </span>
                          <span className="max-w-[7rem] truncate max-sm:hidden">{who.name || 'Profile'}</span>
                        </a>
                      </Button>
                      <SignOutButton className="text-white/80 hover:bg-white/10 hover:text-white max-sm:hidden" />
                    </>
                  ) : (
                    <>
                      <Button asChild variant="ghost" size="sm" className="text-white hover:bg-white/10 hover:text-white">
                        <a href="/sign-in">Sign in</a>
                      </Button>
                      <Button asChild variant="cta" size="sm" className="max-[380px]:hidden">
                        <a href="/sign-in?next=/me">
                          <UserRound aria-hidden="true" /> Create profile
                        </a>
                      </Button>
                    </>
                  )}
                </nav>
              </div>
            </header>
            <OfflineBanner text="You are offline. What you see may be out of date." />
            <main id="main" className="min-h-[60vh] overflow-x-clip">
              {children}
            </main>
            <footer className="bg-ink text-white/70">
              <div className="page-wrap grid gap-10 py-16 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr]">
                <div className="max-w-sm">
                  <Logo name={name} onDark />
                  <p className="mt-4 text-sm leading-relaxed">
                    Jobs for teachers and school staff, posted directly by schools on the Campus network. Every posting shows its salary. No agents, no fees for candidates – ever.
                  </p>
                </div>
                <nav aria-label="Find work">
                  <p className="mb-4 text-xs font-bold uppercase tracking-wider text-white">Find work</p>
                  <ul className="space-y-2.5 text-sm">
                    <li><a className={footerLink} href="/jobs">All openings</a></li>
                    <li><a className={footerLink} href="/jobs?role=pgt">PGT jobs</a></li>
                    <li><a className={footerLink} href="/jobs?role=tgt">TGT jobs</a></li>
                    <li><a className={footerLink} href="/jobs?role=prt">Primary teacher jobs</a></li>
                  </ul>
                </nav>
                <nav aria-label="By board">
                  <p className="mb-4 text-xs font-bold uppercase tracking-wider text-white">By board</p>
                  <ul className="space-y-2.5 text-sm">
                    <li><a className={footerLink} href="/jobs?board=cbse">CBSE schools</a></li>
                    <li><a className={footerLink} href="/jobs?board=icse">ICSE schools</a></li>
                    <li><a className={footerLink} href="/jobs?board=state">State-board schools</a></li>
                  </ul>
                </nav>
                <nav aria-label="Your account">
                  <p className="mb-4 text-xs font-bold uppercase tracking-wider text-white">You</p>
                  <ul className="space-y-2.5 text-sm">
                    <li><a className={footerLink} href="/me">Your profile</a></li>
                    <li><a className={footerLink} href="/me/applications">Your applications</a></li>
                    <li><a className={footerLink} href="/sign-in">Sign in</a></li>
                  </ul>
                </nav>
              </div>
              <div className="border-t border-white/10">
                <p className="page-wrap py-6 text-xs text-white/55">
                  &copy; {new Date().getFullYear()} {name}. Only schools holding the Careers product post here.
                </p>
              </div>
            </footer>
          </MotionProvider>
          </SignedInProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
