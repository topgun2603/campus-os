import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { LOCALES, languageName } from '../src/i18n';
import { siteName, siteOrigin } from '../src/site';
import { MotionProvider, OfflineBanner } from '../src/ui/motion';
import { Icon, Logo } from '../src/ui/parts';
import { requestStrings } from './strings';
import './globals.css';

/**
 * The marketplace shell: header with search, footer with the language
 * switch, the offline banner, and the one MotionConfig every animation runs
 * under (reduced motion honoured once, here).
 */
export async function generateMetadata(): Promise<Metadata> {
  const name = siteName();
  const { t } = await requestStrings();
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
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#0A6B3D' },
    { media: '(prefers-color-scheme: dark)', color: '#0A1F15' },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, t } = await requestStrings();
  const name = siteName();
  return (
    <html lang={locale}>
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
      </head>
      <body>
        <MotionProvider>
          <a className="skip" href="#main">
            {t.skip}
          </a>
          <header className="topbar">
            <div className="topbar-inner">
              <a href="/" className="brand-link" aria-label={`${name} - ${t.home}`}>
                <Logo name={name} />
              </a>
              <form action="/search" method="get" role="search" className="top-search">
                <label htmlFor="top-q" className="sr-only">
                  {t.searchHint}
                </label>
                <span className="top-search-icon">{Icon.search(18)}</span>
                <input id="top-q" name="q" type="search" placeholder={t.searchHint} autoComplete="off" enterKeyHint="search" maxLength={100} />
              </form>
              <nav className="topnav" aria-label={t.footerExplore}>
                <a href="/search">{t.browse}</a>
              </nav>
            </div>
          </header>
          <OfflineBanner text={t.offlineBanner} />
          <main id="main">{children}</main>
          <footer className="footer">
            <div className="footer-inner">
              <div>
                <Logo name={name} />
                <p className="footer-about">{t.footerAbout}</p>
              </div>
              <nav aria-label={t.footerExplore}>
                <p className="footer-title">{t.footerExplore}</p>
                <ul>
                  <li>
                    <a href="/search">{t.allCourses}</a>
                  </li>
                  <li>
                    <a href="/search?sort=newest">{t.newest}</a>
                  </li>
                  <li>
                    <a href="/search?price=free">{t.priceFree}</a>
                  </li>
                </ul>
              </nav>
              <nav aria-label={t.footerLanguage}>
                <p className="footer-title">{t.footerLanguage}</p>
                <ul>
                  {LOCALES.map((l) => (
                    <li key={l}>
                      <a href={`/lang?to=${l}`} hrefLang={l} lang={l} aria-current={l === locale ? 'true' : undefined} rel="nofollow">
                        {languageName(l)}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
            <p className="footer-legal">© {new Date().getFullYear()} {name}</p>
          </footer>
        </MotionProvider>
      </body>
    </html>
  );
}
