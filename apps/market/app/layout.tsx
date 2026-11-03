import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { ShieldCheck } from 'lucide-react';
import { tokens } from '@ai-school/tokens';
import { isDemo } from '../src/market-api';
import { siteName, siteOrigin } from '../src/site';
import { CATEGORY } from '../src/labels';
import { CartProvider } from '../src/cart-store';
import { QueryProvider } from '../src/data/query-provider';
import { CartDrawer } from '../src/shell/cart-drawer';
import { Header } from '../src/shell/header';
import { MotionProvider, OfflineBanner } from '../src/ui/motion';
import { DemoBadge, Logo } from '../src/ui/parts';
import { fixtureBuyer } from '../src/fixtures/index';
import { currentVisitor } from './session';
import './globals.css';

/**
 * The storefront shell: the trust strip, the header with search and the
 * basket, the school-store strip for a parent, the footer, and the one
 * MotionConfig every animation runs under.
 */
export function generateMetadata(): Metadata {
  const name = siteName();
  return {
    metadataBase: siteOrigin(),
    title: { default: `${name} – Everything a school needs, from sellers you can trust`, template: `%s | ${name}` },
    description:
      'Lab equipment, sports gear, furniture, stationery, uniforms, books and technology for Indian schools, from verified sellers. GST invoices on every order, and escrow: the seller is paid only after delivery.',
    applicationName: name,
    openGraph: { type: 'website', siteName: name, locale: 'en_IN' },
    twitter: { card: 'summary_large_image' },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'light',
  themeColor: tokens.brand.market.paper,
};

const footerLink = 'hover:text-white';

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { who } = await currentVisitor();
  const name = siteName();
  const demo = isDemo();
  const buyer = who?.kind === 'parent' && demo ? fixtureBuyer('parent') : null;
  const parent = buyer?.kind === 'parent' ? buyer : null;
  return (
    <html lang="en-IN" data-theme="light">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter+Tight:wght@400;500;600;700&display=swap" />
        <noscript>
          <style>{'.rv{opacity:1!important;transform:none!important}'}</style>
        </noscript>
      </head>
      <body className="min-h-dvh">
        <QueryProvider>
          <MotionProvider>
            <CartProvider>
              <a className="absolute -top-16 left-3 z-[60] rounded-button bg-ink px-4 py-2.5 font-semibold text-white focus:top-3" href="#main">
                Skip to content
              </a>
              <div className="bg-ink text-white">
                <div className="page-wrap flex h-9 items-center justify-between gap-3 text-[12.5px]">
                  <p className="flex min-w-0 items-center gap-2 text-white/80">
                    <ShieldCheck className="size-3.5 flex-none text-cta" aria-hidden="true" />
                    <span className="truncate">
                      <span className="text-white">Escrow on every order</span>
                      <span className="max-sm:hidden"> – sellers are paid only after delivery. GST invoice with every order.</span>
                    </span>
                  </p>
                  {demo ? <DemoBadge /> : null}
                </div>
              </div>
              <Header name={name} who={who} />
              {parent ? (
                <div className="border-b bg-secondary text-secondary-foreground">
                  <p className="page-wrap flex min-h-10 flex-wrap items-center gap-x-2 py-2 text-[13px]">
                    <span className="font-semibold">{parent.school.name} store</span>
                    <span aria-hidden="true" className="max-sm:hidden">·</span>
                    <span>Shopping for {parent.children.map((c) => c.name.split(' ')[0]).join(' and ')}</span>
                  </p>
                </div>
              ) : null}
              <OfflineBanner text="You are offline. Your basket is saved on this device." />
              <main id="main" className="min-h-[60vh] overflow-x-clip">
                {children}
              </main>
              <footer className="mt-24 bg-ink text-white/65">
                <div className="page-wrap grid gap-12 py-16 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr]">
                  <div className="max-w-sm">
                    <Logo name={name} onDark />
                    <p className="mt-5 text-[14px] leading-relaxed">
                      The marketplace for Indian schools. Every seller is verified, every order carries a GST invoice from the seller, and your money is held in escrow until the goods arrive.
                    </p>
                  </div>
                  <nav aria-label="Shop">
                    <p className="mb-4 text-[12px] font-semibold uppercase tracking-[0.14em] text-white">Shop</p>
                    <ul className="space-y-2.5 text-[14px]">
                      {(Object.keys(CATEGORY) as (keyof typeof CATEGORY)[]).slice(0, 6).map((k) => (
                        <li key={k}>
                          <a className={footerLink} href={`/c/${k}`}>
                            {CATEGORY[k].label}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </nav>
                  <nav aria-label="For schools">
                    <p className="mb-4 text-[12px] font-semibold uppercase tracking-[0.14em] text-white">For schools</p>
                    <ul className="space-y-2.5 text-[14px]">
                      <li><a className={footerLink} href="/search?bulk=1">Bulk pricing</a></li>
                      <li><a className={footerLink} href="/sellers">All sellers</a></li>
                      <li><a className={footerLink} href="/orders">Orders and quotes</a></li>
                      <li><a className={footerLink} href="/sign-in">Sign in with your school account</a></li>
                    </ul>
                  </nav>
                  <nav aria-label="Help">
                    <p className="mb-4 text-[12px] font-semibold uppercase tracking-[0.14em] text-white">How it works</p>
                    <ul className="space-y-2.5 text-[14px]">
                      <li>Escrow until delivery</li>
                      <li>GST invoice from each seller</li>
                      <li>Free returns within 10 days</li>
                      <li>Parents buy from their school&rsquo;s store</li>
                    </ul>
                  </nav>
                </div>
                <div className="border-t border-white/10">
                  <p className="page-wrap py-6 text-[12px] text-white/50">
                    &copy; {new Date().getFullYear()} {name}. Sellers are independent businesses; each is the supplier on its own tax invoice.
                  </p>
                </div>
              </footer>
              <CartDrawer buyerKind={who?.kind ?? null} />
            </CartProvider>
          </MotionProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
