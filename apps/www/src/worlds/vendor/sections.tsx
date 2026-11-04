'use client';

import { motion } from 'framer-motion';
import { useCalm } from './calm.ts';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { Button } from '../../ui/button.tsx';
import { EASE, Marquee, Reveal, Stagger, StaggerItem, Tilt } from '../../ui/motion.tsx';
import { Coin, Guilloche, Line, ORDER, Rule, Sheet, Stamp } from './paper.tsx';

export function Hero({ signUp, signIn }: { signUp: string; signIn: string }) {
  const reduce = useCalm();
  return (
    <section className="vendor-night grain relative isolate overflow-hidden text-white">
      <Guilloche className="absolute -right-[12%] -top-[28%] -z-10 w-[min(1100px,120vw)] text-cta/25" />
      <Guilloche className="absolute -bottom-[42%] -left-[22%] -z-10 w-[820px] text-white/10" />
      <div className="page-wrap grid min-h-dvh grid-cols-1 content-end items-center gap-6 pb-14 pt-24 lg:content-center lg:grid-cols-[minmax(0,1.18fr)_minmax(0,0.82fr)] lg:gap-8 lg:pb-16 lg:pt-24">
        <div>
          <p className="inline-flex border border-dashed border-white/40 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-white/85 sm:text-[12px]">
            For uniform, book and stationery suppliers
          </p>
          <h1 className="mt-5 font-display text-[clamp(4.5rem,11.2vw,10.5rem)] font-extrabold leading-[0.84] tracking-[-0.03em] [font-variation-settings:'opsz'_96]">
            Follow
            <br />
            the <span className="text-cta">rupee.</span>
          </h1>
          <p className="mt-6 max-w-[34rem] text-[17px] leading-relaxed text-white/80 sm:text-[20px]">
            A parent pays before you pack a carton. Escrow holds the money, not us. You ship, and your share is on its way to your bank.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Button asChild size="lg">
              <a href={signUp}>
                Start selling <ArrowRight />
              </a>
            </Button>
            <Button asChild size="lg" variant="glass">
              <a href={signIn}>I already sell here</a>
            </Button>
          </div>
          <a href="#the-order" className="mt-6 hidden min-h-11 items-center gap-2 font-mono text-[12px] uppercase tracking-[0.12em] text-white/75 hover:text-white lg:inline-flex">
            <ArrowDown className="size-4" aria-hidden="true" /> Scroll, and follow one order
          </a>
        </div>

        <Tilt className="relative mx-auto hidden w-full max-w-[420px] lg:block" degrees={4}>
          {/* The carbon copy underneath. */}
          <div aria-hidden="true" className="vendor-kraft vendor-perf absolute inset-x-3 inset-y-2 translate-x-4 rotate-[4deg] opacity-90" />
          <Sheet className="relative rotate-[-2.5deg]" inner="px-7 py-8">
            <Invoice />
            <motion.div
              className="rv absolute bottom-[17%] left-[6%]"
              initial={reduce ? false : { opacity: 0, scale: 2.2 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.75, duration: 0.32, ease: EASE }}
            >
              <Stamp tone="mint" rotate={-11} className="text-[34px]" sub="Sample order">
                Paid
              </Stamp>
            </motion.div>
          </Sheet>
        </Tilt>
      </div>
    </section>
  );
}

function Invoice() {
  return (
    <div role="img" aria-label={`A sample tax invoice for a uniform set, total ${ORDER.total} rupees, stamped paid.`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-display text-[20px] font-extrabold tracking-[-0.03em]">Tax invoice</p>
          <p className="font-mono text-[11px] text-ink/70">No. {ORDER.no}</p>
        </div>
        <p className="text-right font-mono text-[10.5px] leading-snug text-ink/70">
          Supplier GSTIN
          <br />
          <b className="text-ink">{ORDER.gstin}</b>
        </p>
      </div>
      <Rule className="my-3" />
      {ORDER.lines.map((l) => (
        <div key={l.name} className="font-mono">
          <Line label={l.name} value={l.amount} />
          <p className="-mt-1 mb-1 text-[10.5px] text-ink/65">
            HSN {l.hsn} x {l.qty}
          </p>
        </div>
      ))}
      <Rule />
      <Line label="Taxable value" value={ORDER.taxable} />
      <Line label="CGST" value={ORDER.cgst} />
      <Line label="SGST" value={ORDER.sgst} />
      <Rule />
      <div className="flex items-end justify-end gap-3 pt-5">
        <span className="pb-1.5 font-mono text-[12px] font-bold">Total</span>
        <span className="tabular font-display text-[44px] font-extrabold leading-none tracking-[-0.026em]">₹{ORDER.total.split('.')[0]}</span>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <div aria-hidden="true" className="vendor-barcode h-9 flex-1" />
        <Coin size={44} />
      </div>
    </div>
  );
}

const ROWS: { title: string; body: string; art: React.ReactNode }[] = [
  {
    title: 'GST on every line',
    body: 'HSN and slab sit on each SKU. Intra-state or inter-state is worked out from your GSTIN and the school. You are the supplier on the invoice.',
    art: (
      <div className="font-mono text-[12px] leading-relaxed">
        <p>Within Tamil Nadu: CGST + SGST</p>
        <p>Madurai to Kochi: IGST</p>
      </div>
    ),
  },
  {
    title: 'Only what you need to deliver',
    body: 'A delivery name, phone, address and PIN code. Never the child, the class or the family’s account.',
    art: (
      <div className="font-mono text-[12px] leading-[1.9]">
        <p>
          Ship to: Meenakshi R., 625 002
        </p>
        <p>
          Child: <span className="vendor-redact px-1">xxxxxxxxxx</span>
          <span className="sr-only">not shown</span>
        </p>
        <p>
          Class: <span className="vendor-redact px-1">xxxxx</span>
          <span className="sr-only">not shown</span>
        </p>
      </div>
    ),
  },
  {
    title: 'Orders one school at a time',
    body: 'Paid, accepted, shipped, delivered. Work through a school’s orders together, so a whole class can go in one carton.',
    art: (
      <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
        {['paid', 'accepted', 'shipped', 'delivered'].map((s) => (
          <span key={s} className="border border-ink/50 px-1.5 py-0.5">
            {s}
          </span>
        ))}
      </div>
    ),
  },
  {
    title: 'Your bank changes with two people',
    body: 'You propose a new account. A second person has to approve it, so a stolen password cannot redirect a payout. We keep only the last four digits.',
    art: (
      <div className="font-mono text-[12px] leading-relaxed">
        <p>a/c ending 4821</p>
        <p className="mt-1 flex gap-4 font-serif text-[20px] italic text-primary">
          <span className="border-b border-ink/50 pr-4">first</span>
          <span className="border-b border-ink/50 pr-4">second</span>
        </p>
      </div>
    ),
  },
  {
    title: 'Every move on the record',
    body: 'Each one is written to the audit trail with who did it and when, in the same breath as the move itself.',
    art: <p className="font-mono text-[12px] leading-relaxed">11:42 shipped, by you.</p>,
  },
];

/** The seller's desk, as an account book. */
export function Ledger() {
  return (
    <section className="vendor-ledger [--margin:1rem] sm:[--margin:3.5rem]" aria-labelledby="ledger-title">
      <div className="page-wrap py-20 sm:py-28 lg:grid lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)] lg:gap-14">
        <div className="pl-3 sm:pl-14 lg:sticky lg:top-24 lg:self-start">
          <p className="font-mono text-[12px] uppercase tracking-[0.14em] text-primary">The seller’s account book</p>
          <h2 id="ledger-title" className="mt-4 font-display text-[clamp(2.75rem,5.6vw,5.25rem)] font-extrabold leading-[0.92] tracking-[-0.028em] text-ink">
            Written down, line by line.
          </h2>
          <p className="mt-5 max-w-sm text-[17px] leading-relaxed text-ink/80">
            Your portal has a catalogue, orders, payouts and KYC. It is built like the books you already keep.
          </p>
        </div>
        <Stagger className="mt-12 pl-3 sm:pl-14 lg:mt-0 lg:pl-0" gap={0.06}>
          <div className="hidden grid-cols-[3rem_minmax(0,1fr)_15rem] gap-4 border-b-2 border-ink pb-2 font-mono text-[11px] uppercase tracking-[0.12em] text-ink/70 md:grid">
            <span>No.</span>
            <span>Particulars</span>
            <span>On the page</span>
          </div>
          {ROWS.map((r, i) => (
            <StaggerItem key={r.title} className="grid gap-x-4 gap-y-3 border-b border-ink/30 py-6 transition-colors hover:bg-highlight/70 md:grid-cols-[3rem_minmax(0,1fr)_15rem]">
              <span aria-hidden="true" className="font-mono text-[14px] font-bold text-primary">
                {String(i + 1).padStart(2, '0')}
              </span>
              <div>
                <h3 className="font-display text-[24px] font-bold leading-tight tracking-[-0.025em] text-ink">{r.title}</h3>
                <p className="mt-2 max-w-md text-[15px] leading-relaxed text-ink/80">{r.body}</p>
              </div>
              <div className="self-center text-ink">{r.art}</div>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  );
}

const SHELVES = ['Uniforms', 'Books', 'Stationery'];
const THINGS = ['Winter blazer, size 32', 'NCERT Maths, Class 9', 'Long notebook, 200 pages', 'House T-shirt, red', 'Hindi workbook, Class 3', 'Geometry box', 'Pinafore, age 8', 'Atlas, middle school', 'Crayons, 24 shades'];

/** The list every parent gets in June, too big for the page. */
export function Shelves() {
  return (
    <section className="overflow-hidden bg-cta text-cta-foreground" aria-labelledby="shelves-title">
      <div className="page-wrap flex flex-wrap items-end justify-between gap-x-10 gap-y-2 pt-12">
        <h2 id="shelves-title" className="font-mono text-[12.5px] font-bold uppercase tracking-[0.14em]">
          What you can sell today
        </h2>
        <p className="max-w-md text-[16px] font-medium leading-snug">Everything on the list every parent gets in June. You choose your categories during KYC.</p>
      </div>
      <Marquee className="mt-5" seconds={26}>
        {SHELVES.map((s) => (
          <span key={s} className="flex flex-none items-center whitespace-nowrap font-display text-[clamp(5rem,17vw,16rem)] font-extrabold leading-[1] tracking-[-0.03em]">
            {s}
            <Coin size={120} className="mx-[0.25em] size-[0.6em]" tone="pale" />
          </span>
        ))}
      </Marquee>
      <Marquee className="bg-ink py-4 text-white" seconds={40} reverse>
        {THINGS.map((t) => (
          <span key={t} className="mx-2 flex flex-none items-center gap-2 border border-dashed border-white/45 px-3 py-1.5 font-mono text-[13px]">
            <span aria-hidden="true" className="size-2 rounded-full bg-cta" />
            {t}
          </span>
        ))}
      </Marquee>
    </section>
  );
}

const NOT_YET = [
  ['Self sign-up', 'The page is ready. It will tell you plainly if it has not opened yet.'],
  ['Parent checkout and live settlement', 'The money path above is the one the order’s schema is built on. Real payments start with the school store.'],
  ['Our KYC review desk', 'The form and your status timeline are built. The queue our reviewers work from is still to come.'],
];

export function Close({ signUp, signIn }: { signUp: string; signIn: string }) {
  return (
    <section className="grain relative isolate overflow-hidden bg-hero-to text-white">
      <Guilloche className="absolute -left-[14%] top-[-30%] -z-10 w-[900px] text-white/20" />
      <div className="page-wrap grid gap-12 py-24 sm:py-32 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center">
        <Reveal>
          <h2 className="font-display text-[clamp(3rem,7.4vw,7rem)] font-extrabold leading-[0.9] tracking-[-0.03em]">
            This June,
            <br />
            sell without
            <br />
            <span className="font-serif font-normal italic tracking-[-0.02em] text-cta">the chase.</span>
          </h2>
          <p className="mt-6 max-w-xl text-[18px] leading-relaxed text-white/80">
            Nothing to sign up. Nothing to list. A commission only on orders you deliver, agreed with you during KYC and shown on every settlement.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <a href={signUp}>
                Create a seller account <ArrowRight />
              </a>
            </Button>
            <Button asChild size="lg" variant="glass">
              <a href={signIn}>Sign in</a>
            </Button>
          </div>
        </Reveal>
        <Reveal delay={0.1}>
          <Sheet className="rotate-[1.5deg]" inner="px-6 py-8">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-[22px] font-extrabold tracking-[-0.03em]">Not stamped yet</h3>
              <Stamp tone="ember" rotate={6} className="text-[15px]">
                Coming
              </Stamp>
            </div>
            <Rule className="my-3" />
            <ul className="space-y-3">
              {NOT_YET.map(([t, b]) => (
                <li key={t}>
                  <p className="font-mono text-[13px] font-bold">{t}</p>
                  <p className="mt-0.5 text-[14px] leading-snug text-ink/80">{b}</p>
                </li>
              ))}
            </ul>
          </Sheet>
        </Reveal>
      </div>
    </section>
  );
}
