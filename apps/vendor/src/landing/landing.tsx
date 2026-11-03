import {
  ArrowRight,
  BadgeCheck,
  BadgeIndianRupee,
  BookOpen,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Fingerprint,
  Landmark,
  Lock,
  PackageCheck,
  PencilRuler,
  Receipt,
  School,
  Shirt,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Truck,
  UserRoundCheck,
  Vault,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Reveal, StaggerGrid, StaggerItem } from '../ui/motion.tsx';
import { PublicFooter, PublicHeader } from './chrome.tsx';
import { Faq, type Question } from './faq.tsx';
import { HeroArt } from './hero-art.tsx';

/**
 * The public landing page (S4-PUB-27): why a supplier should sell to schools
 * here, how it works, how the money moves, and the way in. Everything here
 * is true of the product as built - escrow states, the two-person bank
 * change, the delivery minimum - so nothing on it has to be walked back.
 */

function Eyebrow({ children, onDark = false }: { children: ReactNode; onDark?: boolean }) {
  return (
    <p
      className={cn(
        'inline-flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-semibold',
        onDark ? 'border border-white/15 bg-white/[0.07] text-white/85 backdrop-blur' : 'bg-accent text-accent-foreground',
      )}
    >
      {children}
    </p>
  );
}

function SectionHead({ eyebrow, title, body, center = false }: { eyebrow: string; title: ReactNode; body: string; center?: boolean }) {
  return (
    <Reveal className={cn('max-w-2xl', center && 'mx-auto text-center')}>
      <Eyebrow>
        <Sparkles className="size-3.5" aria-hidden="true" />
        {eyebrow}
      </Eyebrow>
      <h2 className="mt-5 text-balance text-[32px] font-semibold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[44px]">{title}</h2>
      <p className="mt-4 text-pretty text-[17px] leading-relaxed text-muted-foreground">{body}</p>
    </Reveal>
  );
}

const STEPS = [
  {
    Icon: UserRoundCheck,
    title: 'Create your seller account',
    body: 'Sign up with Google, an email link or your mobile number. Two minutes, no paperwork yet.',
  },
  {
    Icon: Fingerprint,
    title: 'Pass KYC once',
    body: 'Your GSTIN, PAN and the bank account payouts go to. We check it, a second reviewer approves it.',
  },
  {
    Icon: ShoppingBag,
    title: 'List your catalogue',
    body: 'Each SKU with its HSN, GST slab and price. Schools choose what their parents can buy.',
  },
  {
    Icon: Truck,
    title: 'Deliver, and get paid',
    body: 'Accept, dispatch, deliver. Your share is released when it ships and settles to your bank.',
  },
];

const FLOW = [
  { Icon: Smartphone, state: 'Paid', title: 'A parent pays upfront', body: 'UPI, card or netbanking, at the school’s own store.' },
  { Icon: Vault, state: 'Held', title: 'Escrow holds it', body: 'Not with us, not with you - with the payment aggregator.' },
  { Icon: Truck, state: 'Released', title: 'You ship it', body: 'Your leg is released into the next settlement cycle.' },
  { Icon: Landmark, state: 'Settled', title: 'It lands in your bank', body: 'Split at settlement: your share, our commission, its GST.' },
];

const CATEGORIES = [
  {
    cover: 'cover-0',
    Icon: Shirt,
    title: 'Uniforms',
    body: 'Shirts, blazers, skirts, sportswear and ties - by size, by school.',
    examples: ['Winter blazer, size 32', 'House T-shirt, red', 'Pinafore, age 8'],
  },
  {
    cover: 'cover-1',
    Icon: BookOpen,
    title: 'Books',
    body: 'Textbooks and workbooks for every board and class, at the price on the cover.',
    examples: ['NCERT Maths, Class 9', 'Hindi workbook, Class 3', 'Atlas, middle school'],
  },
  {
    cover: 'cover-3',
    Icon: PencilRuler,
    title: 'Stationery',
    body: 'Notebooks, art kits, geometry boxes - the list every parent gets in June.',
    examples: ['Long notebook, 200 pages', 'Geometry box', 'Crayons, 24 shades'],
  },
];

const FEATURES = [
  {
    Icon: Receipt,
    title: 'GST done right, every time',
    body: 'HSN and slab on each SKU. Intra-state or inter-state worked out from your GSTIN and the school, on every line.',
    wide: true,
  },
  {
    Icon: Lock,
    title: 'Only what you need to deliver',
    body: 'A name, a phone, an address and a pincode. Never the child, the class or the family’s account.',
  },
  {
    Icon: Building2,
    title: 'One school at a time',
    body: 'Orders arrive grouped by school, so a whole class ships in one carton.',
  },
  {
    Icon: BadgeCheck,
    title: 'Bank changes need two people',
    body: 'Nobody can quietly redirect your payouts. A new account waits for two of our operators.',
  },
  {
    Icon: ClipboardCheck,
    title: 'Every move on the record',
    body: 'Accepted, shipped, delivered - each one written to the school’s audit trail with who did it and when.',
    
  },
];

const QUESTIONS: Question[] = [
  {
    q: 'What does it cost to sell here?',
    a: 'Nothing to sign up and nothing to list. We take a commission only on orders you deliver, agreed with you during KYC, with GST on the commission shown separately on every settlement.',
  },
  {
    q: 'When do I get paid?',
    a: 'A parent pays when they order, and the money is held in escrow by the payment aggregator. Your share is released as soon as you mark the order shipped and settles to your bank in the aggregator’s next settlement cycle.',
  },
  {
    q: 'What do I need for KYC?',
    a: 'A GSTIN, the PAN it carries, and the current account your payouts should go to - holder name, IFSC and account number. We keep only the last four digits of the account; the full number goes to the aggregator.',
  },
  {
    q: 'Which schools will see my products?',
    a: 'Once your KYC is approved, the platform approves you for schools one by one. Each school then chooses which of your SKUs its parents can buy at each campus.',
  },
  {
    q: 'Can I change the bank account later?',
    a: 'Yes, from Payouts. The new account takes over only after the platform records it with the aggregator and a second operator approves - so a stolen password can never redirect your money.',
  },
];

export function Landing({ name, signedIn }: { name: string; signedIn: boolean }) {
  return (
    <>
      {/* ------------------------------------------------------------ hero */}
      <div className="band relative isolate overflow-hidden text-white">
        <div className="dots pointer-events-none absolute inset-0 -z-10 text-white/60 [mask-image:radial-gradient(70%_60%_at_30%_30%,black,transparent)]" />
        <PublicHeader name={name} signedIn={signedIn} dark />
        <section className="page-wrap grid grid-cols-1 items-center gap-14 pb-20 pt-32 sm:pt-36 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-10 lg:pb-28 lg:pt-40">
          <div>
            <Reveal>
              <Eyebrow onDark>
                <span className="size-1.5 rounded-full bg-cta" aria-hidden="true" />
                For uniform, book and stationery suppliers
              </Eyebrow>
            </Reveal>
            <Reveal delay={0.06}>
              <h1 className="mt-6 text-balance text-[40px] font-semibold leading-[1.04] tracking-[-0.032em] sm:text-[58px] lg:text-[64px]">
                Sell to every school on the network.{' '}
                <span className="font-serif text-[1.08em] font-normal italic tracking-[-0.02em] text-cta">Get paid</span> the day you
                deliver.
              </h1>
            </Reveal>
            <Reveal delay={0.12}>
              <p className="mt-6 max-w-xl text-pretty text-[17px] leading-relaxed text-white/75 sm:text-[19px]">
                List your catalogue once. Schools choose what their parents can buy, parents pay upfront, and escrow holds every rupee
                until you ship. No chasing payments. No unpaid invoices.
              </p>
            </Reveal>
            <Reveal delay={0.18}>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Button asChild variant="cta" size="xl">
                  <a href={signedIn ? '/dashboard' : '/sign-up'}>
                    {signedIn ? 'Open your dashboard' : 'Start selling - it’s free'} <ArrowRight aria-hidden="true" />
                  </a>
                </Button>
                {signedIn ? null : (
                  <Button asChild variant="glass" size="xl">
                    <a href="/sign-in">I already sell here</a>
                  </Button>
                )}
              </div>
            </Reveal>
            <Reveal delay={0.24}>
              <ul className="mt-10 grid max-w-xl gap-3 text-[14px] text-white/70 sm:grid-cols-3">
                {['No listing fee', 'Commission only on delivery', 'GST invoices built in'].map((t) => (
                  <li key={t} className="flex items-center gap-2">
                    <CheckCircle2 className="size-4 flex-none text-cta" aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
          <HeroArt />
        </section>
        {/* The band's soft edge into the page. */}
        <div className="h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />
      </div>

      <main id="main">
        {/* ------------------------------------------------------- trust strip */}
        <section aria-label="Why sellers trust it" className="border-b bg-card">
          <div className="page-wrap grid grid-cols-2 gap-x-6 gap-y-5 py-8 md:grid-cols-4">
            {[
              [Vault, 'Escrow on every order', 'Funds never rest with us'],
              [FileText, 'GST-ready invoices', 'HSN, slab and place of supply'],
              [BadgeCheck, 'Two-person bank changes', 'Payouts cannot be redirected'],
              [School, 'Schools approve you', 'Sold where you are wanted'],
            ].map(([Icon, title, body]) => {
              const I = Icon as typeof Vault;
              return (
                <div key={title as string} className="flex items-start gap-3">
                  <span className="grid size-10 flex-none place-items-center rounded-[12px] bg-accent text-primary">
                    <I className="size-[18px]" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-[14px] font-semibold text-ink">{title as string}</p>
                    <p className="text-[13px] text-muted-foreground">{body as string}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ------------------------------------------------------ how it works */}
        <section id="how" className="scroll-mt-20 py-24 sm:py-32">
          <div className="page-wrap">
            <SectionHead
              eyebrow="How it works"
              title={
                <>
                  From sign-up to your first settlement, in <span className="text-gradient">four steps</span>.
                </>
              }
              body="No sales calls and no tender paperwork. Pass KYC once and every school on the network can buy from you."
            />
            <StaggerGrid className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map(({ Icon, title, body }, i) => (
                <StaggerItem key={title} className="group relative rounded-card border bg-card p-6 shadow-soft">
                  <div className="flex items-center justify-between">
                    <span className="grid size-12 place-items-center rounded-[14px] bg-gradient-to-br from-primary to-deep text-white shadow-glow">
                      <Icon className="size-[22px]" aria-hidden="true" />
                    </span>
                    <span className="font-serif text-[44px] italic leading-none text-primary/15">{String(i + 1).padStart(2, '0')}</span>
                  </div>
                  <h3 className="mt-6 text-[18px] font-semibold tracking-[-0.015em] text-ink">{title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{body}</p>
                </StaggerItem>
              ))}
            </StaggerGrid>
          </div>
        </section>

        {/* ----------------------------------------------------------- escrow */}
        <section id="payouts" className="scroll-mt-20 pb-24 sm:pb-32">
          <div className="page-wrap">
            <div className="band relative overflow-hidden rounded-[32px] px-6 py-14 text-white sm:px-12 sm:py-20">
              <div className="dots pointer-events-none absolute inset-0 text-white/50 [mask-image:radial-gradient(60%_70%_at_80%_20%,black,transparent)]" />
              <div className="relative grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center">
                <Reveal>
                  <Eyebrow onDark>
                    <BadgeIndianRupee className="size-3.5" aria-hidden="true" />
                    Payouts through escrow
                  </Eyebrow>
                  <h2 className="mt-5 text-balance text-[32px] font-semibold leading-[1.08] tracking-[-0.035em] sm:text-[44px]">
                    The money is there before you pack the carton.
                  </h2>
                  <p className="mt-4 max-w-lg text-pretty text-[17px] leading-relaxed text-white/75">
                    Every order is paid before it reaches you. An RBI-regulated payment aggregator holds it and splits it at settlement -
                    your share to your bank, our commission to us. Funds never rest with the platform.
                  </p>
                  <div className="mt-8 grid max-w-md grid-cols-2 gap-3">
                    <div className="rounded-[18px] border border-white/10 bg-white/[0.06] p-4 backdrop-blur">
                      <p className="text-[13px] text-white/60">Credit risk</p>
                      <p className="mt-1 text-[22px] font-semibold tracking-[-0.02em]">Zero</p>
                    </div>
                    <div className="rounded-[18px] border border-white/10 bg-white/[0.06] p-4 backdrop-blur">
                      <p className="text-[13px] text-white/60">Invoices to chase</p>
                      <p className="mt-1 text-[22px] font-semibold tracking-[-0.02em]">None</p>
                    </div>
                  </div>
                </Reveal>
                <StaggerGrid as="ul" className="relative grid gap-3">
                  {FLOW.map(({ Icon, state, title, body }, i) => (
                    <StaggerItem
                      key={state}
                      className="relative flex items-center gap-4 rounded-[20px] border border-white/10 bg-white/[0.06] p-4 backdrop-blur sm:p-5"
                    >
                      <span
                        className={cn(
                          'grid size-12 flex-none place-items-center rounded-[14px]',
                          i === FLOW.length - 1 ? 'bg-cta text-cta-foreground' : 'bg-white/10 text-white',
                        )}
                      >
                        <Icon className="size-[22px]" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[16px] font-semibold">{title}</p>
                        <p className="text-[14px] text-white/65">{body}</p>
                      </div>
                      <span className="hidden flex-none rounded-full border border-white/15 px-2.5 py-1 text-[12px] font-semibold text-white/80 sm:inline">
                        {state}
                      </span>
                      {i < FLOW.length - 1 ? (
                        <span className="absolute -bottom-3 left-[2.4rem] z-10 h-3 w-px bg-white/25 sm:left-[2.65rem]" aria-hidden="true" />
                      ) : null}
                    </StaggerItem>
                  ))}
                </StaggerGrid>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- categories */}
        <section id="categories" className="scroll-mt-20 pb-24 sm:pb-32">
          <div className="page-wrap">
            <SectionHead
              eyebrow="What you can sell"
              title="Everything on a school's back-to-school list."
              body="Three categories today, each with the GST slabs and HSN codes it needs. You choose which ones you are listed for during KYC."
            />
            <StaggerGrid className="mt-14 grid gap-5 md:grid-cols-3">
              {CATEGORIES.map(({ cover, Icon, title, body, examples }) => (
                <StaggerItem key={title} className="overflow-hidden rounded-card border bg-card shadow-soft">
                  <div className={cn(cover, 'relative h-40 overflow-hidden p-6 text-white')}>
                    <div className="dots absolute inset-0 text-white/40 [mask-image:linear-gradient(to_left,black,transparent)]" />
                    <Icon className="absolute -bottom-6 -right-4 size-40 text-white/15" strokeWidth={1.25} aria-hidden="true" />
                    <span className="relative grid size-12 place-items-center rounded-[14px] bg-white/15 backdrop-blur">
                      <Icon className="size-6" aria-hidden="true" />
                    </span>
                    <p className="relative mt-5 text-[22px] font-semibold tracking-[-0.02em]">{title}</p>
                  </div>
                  <div className="p-6">
                    <p className="text-[15px] leading-relaxed text-muted-foreground">{body}</p>
                    <ul className="mt-5 grid gap-2">
                      {examples.map((e) => (
                        <li key={e} className="flex items-center gap-2.5 text-[14px] font-medium text-ink">
                          <PackageCheck className="size-4 text-primary" aria-hidden="true" />
                          {e}
                        </li>
                      ))}
                    </ul>
                  </div>
                </StaggerItem>
              ))}
            </StaggerGrid>
          </div>
        </section>

        {/* ---------------------------------------------------------- features */}
        <section className="border-y bg-card py-24 sm:py-32">
          <div className="page-wrap">
            <SectionHead
              eyebrow="Built for the way schools buy"
              title="The details that make school orders painless."
              body="Made for the June rush and the quiet months either side - from a single shop in Madurai to a mill supplying fifty schools."
              center
            />
            <StaggerGrid className="mt-14 grid gap-5 md:grid-cols-3">
              {FEATURES.map(({ Icon, title, body, wide }) => (
                <StaggerItem
                  key={title}
                  className={cn(
                    'relative overflow-hidden rounded-card border bg-gradient-to-b from-background to-card p-7',
                    wide && 'md:col-span-2',
                  )}
                >
                  <span className="grid size-11 place-items-center rounded-[13px] border bg-card text-primary shadow-soft">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-5 text-[18px] font-semibold tracking-[-0.015em] text-ink">{title}</h3>
                  <p className="mt-2 max-w-lg text-[15px] leading-relaxed text-muted-foreground">{body}</p>
                </StaggerItem>
              ))}
            </StaggerGrid>
          </div>
        </section>

        {/* --------------------------------------------------------------- faq */}
        <section id="faq" className="scroll-mt-20 py-24 sm:py-32">
          <div className="page-wrap grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <SectionHead
              eyebrow="Questions"
              title="What sellers ask us first."
              body="Anything else - commission, delivery areas, invoicing - write to us after you sign up and a real person from the seller team answers."
            />
            <Reveal>
              <Faq items={QUESTIONS} />
            </Reveal>
          </div>
        </section>

        {/* --------------------------------------------------------------- cta */}
        <section className="pb-24 sm:pb-32">
          <div className="page-wrap">
            <Reveal>
              <div className="relative overflow-hidden rounded-[32px] border bg-card px-6 py-14 text-center shadow-card sm:px-12 sm:py-20">
                <div className="pointer-events-none absolute -top-40 left-1/2 size-[520px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--primary)_22%,transparent),transparent)]" />
                <h2 className="relative mx-auto max-w-2xl text-balance text-[32px] font-semibold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[48px]">
                  This June, sell to schools <span className="font-serif font-normal italic text-primary">without the chase.</span>
                </h2>
                <p className="relative mx-auto mt-4 max-w-xl text-[17px] text-muted-foreground">
                  Sign up today and start your KYC. The moment you are approved, schools can start offering your catalogue.
                </p>
                <div className="relative mt-8 flex flex-wrap justify-center gap-3">
                  <Button asChild size="xl">
                    <a href={signedIn ? '/dashboard' : '/sign-up'}>
                      {signedIn ? 'Open your dashboard' : 'Create a seller account'} <ArrowRight aria-hidden="true" />
                    </a>
                  </Button>
                  {signedIn ? null : (
                    <Button asChild size="xl" variant="outline">
                      <a href="/sign-in">Sign in</a>
                    </Button>
                  )}
                </div>
              </div>
            </Reveal>
          </div>
        </section>
      </main>
      <PublicFooter name={name} />
    </>
  );
}
