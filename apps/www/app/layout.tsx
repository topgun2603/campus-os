import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { siteName, siteOrigin } from '../src/site';
import { MotionProvider } from '../src/ui/motion';
import './globals.css';

/** The site's root: fonts and the one MotionConfig every animation runs under. */
export function generateMetadata(): Metadata {
  const name = siteName();
  return {
    metadataBase: siteOrigin(),
    title: { default: `${name} - Software for Indian schools`, template: `%s | ${name}` },
    description: 'The school ERP, Learn, Transport, Vendor and Careers: five products that run alone or together, on one roster.',
    applicationName: name,
    openGraph: { type: 'website', siteName: name, locale: 'en_IN' },
    twitter: { card: 'summary_large_image' },
    formatDetection: { telephone: false },
  };
}

// Light, always (ADR-0023).
export const viewport: Viewport = { width: 'device-width', initialScale: 1, colorScheme: 'light' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" data-theme="light">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,300..800&family=Hanken+Grotesk:wght@400..700&family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400..600&display=swap"
        />
        {/* Entrance animations start hidden; without JavaScript they never run. */}
        <noscript>
          <style>{'.rv{opacity:1!important;transform:none!important}'}</style>
        </noscript>
      </head>
      <body className="min-h-dvh">
        <a className="absolute -top-16 left-3 z-[60] rounded-full bg-black px-4 py-2.5 font-semibold text-white focus:top-3" href="#main">
          Skip to content
        </a>
        <MotionProvider>{children}</MotionProvider>
      </body>
    </html>
  );
}
