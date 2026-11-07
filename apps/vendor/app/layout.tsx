import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { tokens } from '@campus-os/tokens';
import { QueryProvider } from '../src/data/query-provider';
import { siteName, siteOrigin } from '../src/site';
import { MotionProvider, OfflineBanner } from '../src/ui/motion';
import './globals.css';

/**
 * The portal's root: fonts, the one MotionConfig every animation runs under
 * (reduced motion honoured once, here), the query client and the offline
 * banner. The landing, the sign-in pages and the signed-in shell each draw
 * their own frame inside it.
 */
export function generateMetadata(): Metadata {
  const name = siteName();
  return {
    metadataBase: siteOrigin(),
    title: { default: `${name} - Sell to schools across India`, template: `%s | ${name}` },
    description:
      'List uniforms, books and stationery once and sell to every school on the network. Parents pay upfront, escrow holds it, and your payout lands the day you deliver.',
    applicationName: name,
    openGraph: { type: 'website', siteName: name, locale: 'en_IN' },
    twitter: { card: 'summary_large_image' },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Light, always (ADR-0023).
  colorScheme: 'light',
  themeColor: tokens.brand.vendor.card,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // data-theme="light" pins the light tokens whatever the OS prefers.
    <html lang="en-IN" data-theme="light">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,400..700&family=Instrument+Serif:ital@0;1&display=swap"
        />
        {/* Entrance animations start hidden; without JavaScript they never run. */}
        <noscript>
          <style>{'.rv{opacity:1!important;transform:none!important}'}</style>
        </noscript>
      </head>
      <body className="min-h-dvh">
        <QueryProvider>
          <MotionProvider>
            <a
              className="absolute -top-16 left-3 z-[60] rounded-button bg-ink px-4 py-2.5 font-semibold text-white focus:top-3"
              href="#main"
            >
              Skip to content
            </a>
            <OfflineBanner text="You are offline. What you see is what was here when the connection dropped." />
            {children}
          </MotionProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
