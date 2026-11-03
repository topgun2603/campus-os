import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Logo } from '../ui/brand.tsx';
import { Button } from '../ui/button.tsx';

/**
 * The public pages' header and footer. Signed in, the header offers the
 * dashboard instead of sign-in and sign-up.
 */
export function PublicHeader({ name, signedIn, dark = false }: { name: string; signedIn: boolean; dark?: boolean }) {
  return (
    <header
      className={
        dark
          ? 'absolute inset-x-0 top-0 z-40 text-white'
          : 'sticky top-0 z-40 border-b bg-background/80 backdrop-blur-xl backdrop-saturate-150'
      }
    >
      <div className="page-wrap flex h-[72px] items-center gap-6">
        <a href="/" className="rounded-xl" aria-label={`${name} home`}>
          <Logo name={name} onDark={dark} />
        </a>
        <nav aria-label="Sections" className="ml-6 hidden items-center gap-1 lg:flex">
          {[
            ['How it works', '/#how'],
            ['Payouts', '/#payouts'],
            ['What you can sell', '/#categories'],
            ['Questions', '/#faq'],
          ].map(([label, href]) => (
            <a
              key={href}
              href={href}
              className={
                dark
                  ? 'rounded-[10px] px-3 py-2 text-[14px] font-medium text-white/75 transition-colors hover:bg-white/10 hover:text-white'
                  : 'rounded-[10px] px-3 py-2 text-[14px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'
              }
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {signedIn ? (
            <Button asChild variant={dark ? 'cta' : 'default'}>
              <a href="/dashboard">
                Open dashboard <ArrowRight aria-hidden="true" />
              </a>
            </Button>
          ) : (
            <>
              <Button asChild variant={dark ? 'glass' : 'ghost'} className="max-[380px]:hidden">
                <a href="/sign-in">Sign in</a>
              </Button>
              <Button asChild variant={dark ? 'cta' : 'default'}>
                <a href="/sign-up">Start selling</a>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function FooterColumn({ title, children }: { title: string; children: ReactNode }) {
  return (
    <nav aria-label={title}>
      <p className="mb-4 text-[12px] font-semibold uppercase tracking-[0.08em] text-white">{title}</p>
      <ul className="space-y-2.5 text-[14px]">{children}</ul>
    </nav>
  );
}

const footerLink = 'transition-colors hover:text-white';

export function PublicFooter({ name }: { name: string }) {
  return (
    <footer className="band text-white/70">
      <div className="page-wrap grid gap-10 py-16 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr]">
        <div className="max-w-sm">
          <Logo name={name} onDark />
          <p className="mt-5 text-[14px] leading-relaxed">
            The marketplace where schools across India buy uniforms, books and stationery from suppliers they can trust - and where
            every rupee moves through escrow.
          </p>
        </div>
        <FooterColumn title="Sell">
          <li>
            <a className={footerLink} href="/sign-up">
              Start selling
            </a>
          </li>
          <li>
            <a className={footerLink} href="/#how">
              How it works
            </a>
          </li>
          <li>
            <a className={footerLink} href="/#categories">
              Categories
            </a>
          </li>
        </FooterColumn>
        <FooterColumn title="Money">
          <li>
            <a className={footerLink} href="/#payouts">
              Escrow and payouts
            </a>
          </li>
          <li>
            <a className={footerLink} href="/#faq">
              GST and invoices
            </a>
          </li>
        </FooterColumn>
        <FooterColumn title="Account">
          <li>
            <a className={footerLink} href="/sign-in">
              Sign in
            </a>
          </li>
          <li>
            <a className={footerLink} href="/kyc">
              KYC status
            </a>
          </li>
        </FooterColumn>
      </div>
      <div className="border-t border-white/10">
        <div className="page-wrap flex flex-wrap items-center justify-between gap-3 py-6 text-[13px] text-white/55">
          <p>
            &copy; {new Date().getFullYear()} {name}. Payments held and split by an RBI-regulated payment aggregator.
          </p>
          <p>Made in India, for India&apos;s schools.</p>
        </div>
      </div>
    </footer>
  );
}
