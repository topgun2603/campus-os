'use client';

import { AnimatePresence, motion, useInView, useReducedMotion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import { ArrowUpRight, Check, Search, X } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Phone } from '../../ui/devices.tsx';
import { Link } from '../../ui/link.ts';
import { EASE, Reveal, WordsUp } from '../../ui/motion.tsx';

/** The hour and the product it belongs to. The product is the way into its page. */
function Stamp({ time, label, href, dot, tone, note }: { time: string; label: string; href: string; dot: string; tone: 'light' | 'dark'; note?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-3', tone === 'light' ? 'text-white' : 'text-ink')}>
      <span className="font-mono text-[15px] font-medium tracking-[0.08em] tabular">{time}</span>
      <Link
        href={href}
        className={cn(
          'inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors',
          tone === 'light' ? 'border-white/35 hover:bg-white/15' : 'border-ink/30 hover:bg-ink/10',
        )}
      >
        <span aria-hidden="true" className="size-2.5 rounded-full ring-1 ring-white/50" style={{ background: dot }} />
        {label}
        <ArrowUpRight className="size-4" />
      </Link>
      {note ? <span className="rounded-full bg-white px-3 py-1 text-xs font-bold uppercase tracking-[0.08em] text-ink">{note}</span> : null}
    </div>
  );
}

/* ---------- 06:40 Transport ---------- */

const STOPS = [
  { at: 10, name: 'Depot', hideOnPhone: true },
  { at: 34, name: 'Temple Road', hideOnPhone: false },
  { at: 58, name: 'Gandhi Nagar', hideOnPhone: false },
  { at: 82, name: 'Lake View', hideOnPhone: false },
];

function Bus() {
  return (
    <svg viewBox="0 0 220 96" className="h-auto w-[132px] sm:w-[210px]" role="img" aria-label="A yellow school bus">
      <path d="M8 22c0-8 6-14 14-14h146c10 0 18 5 24 14l18 30c3 5 4 9 4 14v8c0 4-3 6-6 6H12c-3 0-4-2-4-6z" fill="var(--home-sun)" />
      <path d="M8 56h206v9H8z" fill="var(--ais-brand-transport-ink)" opacity=".9" />
      {[20, 58, 96, 134].map((x) => (
        <g key={x}>
          <rect x={x} y="18" width="32" height="28" rx="4" fill="color-mix(in oklab, var(--ais-brand-transport-ink) 86%, white)" />
          <circle cx={x + 16} cy="38" r="7" fill="color-mix(in oklab, var(--home-orange) 56%, var(--ais-brand-transport-ink))" />
        </g>
      ))}
      <path d="M172 18h6c6 0 11 3 14 8l11 20h-31z" fill="color-mix(in oklab, var(--ais-brand-transport-ink) 86%, white)" />
      <circle cx="210" cy="72" r="3.5" fill="white" />
      <circle cx="52" cy="80" r="14" fill="var(--home-sil)" />
      <circle cx="52" cy="80" r="5.5" fill="var(--ais-color-surface-paper)" />
      <circle cx="170" cy="80" r="14" fill="var(--home-sil)" />
      <circle cx="170" cy="80" r="5.5" fill="var(--ais-color-surface-paper)" />
    </svg>
  );
}

function Stop({ p, at, name, hideOnPhone }: { p: MotionValue<number>; at: number; name: string; hideOnPhone: boolean }) {
  const reach = at / 88;
  const on = useTransform(p, [reach - 0.03, reach], [0, 1]);
  return (
    <div className={cn('absolute bottom-[100%] -translate-x-1/2 text-center', hideOnPhone && 'hidden sm:block')} style={{ left: `${at}%` }}>
      <span className="mb-1 block whitespace-nowrap text-xs font-semibold text-white sm:text-sm">{name}</span>
      <span className="relative mx-auto grid size-7 place-items-center rounded-full border-2 border-white/80 bg-[var(--home-sil)]">
        <motion.span className="absolute inset-0 grid place-items-center rounded-full bg-white text-ink" style={{ opacity: on }}>
          <Check className="size-4" strokeWidth={3} />
        </motion.span>
      </span>
      <span className="mx-auto block h-4 w-0.5 bg-white/80" />
    </div>
  );
}

export function BusMoment({ dot }: { dot: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ['start 96%', 'end 42%'] });
  const shown = useTransform(p, (v) => (reduce ? 1 : v));
  const x = useTransform(shown, [0, 1], ['0%', '88%']);
  const spin = useTransform(shown, [0, 1], [0, 8]);
  return (
    <section data-stop="1" id="the-day" className="relative pb-[clamp(5rem,14vh,9rem)] pt-[clamp(7rem,18vh,11rem)]">
      <div className="page-wrap grid gap-10 lg:grid-cols-[1.25fr_1fr] lg:items-end">
        <Reveal>
          <Stamp time="06:40" label="Transport" href="/transport" dot={dot} tone="light" />
          <h2 className="mt-6 max-w-[15ch] font-display text-[clamp(2.75rem,6.6vw,6.5rem)] font-extrabold leading-[0.94] tracking-[-0.04em] text-white">
            The bus leaves. <span className="block font-serif font-normal italic tracking-[-0.02em]">Nobody has to call.</span>
          </h2>
          <p className="mt-6 max-w-[46ch] text-lg font-medium leading-relaxed text-white">The crew's own phone is the tracker, with no box to fit in the bus. The attendant taps each child on. The parent watches the minutes fall.</p>
        </Reveal>
        <Reveal delay={0.12} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          <div className="rounded-2xl bg-white p-4 shadow-[0_24px_50px_-24px_rgb(0_0_0/0.6)]">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ais-color-text-muted)]">Parent app, Bus</p>
            <p className="mt-1.5 font-display text-2xl font-bold tracking-[-0.02em] text-[var(--ais-brand-transport-ink)]">6 minutes to Gandhi Nagar</p>
            <p className="text-sm text-[var(--ais-color-text-secondary)]">Bus 4. Diya boarded at 06:52.</p>
          </div>
          <div className="rounded-2xl bg-[var(--ais-brand-transport-ink)] p-4 text-white shadow-[0_24px_50px_-24px_rgb(0_0_0/0.6)]">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/70">Crew mode, Ramesh</p>
            <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              {['Aarav', 'Diya', 'Imran', 'Kavya'].map((n) => (
                <li key={n} className="flex items-center gap-1.5">
                  <Check aria-hidden="true" className="size-3.5 text-[var(--ais-color-semantic-live)]" strokeWidth={3} /> {n}
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </div>

      <div ref={ref} className="relative mt-[clamp(5.5rem,13vh,8rem)]" role="img" aria-label="A school bus drives along its route past three stops as you scroll">
        <div className="relative h-16 bg-[var(--home-sil)] sm:h-20">
          <div className="absolute inset-x-0 top-1/2 h-0 border-t-2 border-dashed border-white/40" />
        </div>
        <div className="absolute inset-x-0 top-0">
          <div className="relative h-0">
            {STOPS.map((s) => (
              <Stop key={s.name} p={shown} at={s.at} name={s.name} hideOnPhone={s.hideOnPhone} />
            ))}
          </div>
        </div>
        <motion.div className="absolute bottom-[calc(100%-2.75rem)] left-0 w-full sm:bottom-[calc(100%-3.5rem)]" style={{ x }}>
          <motion.div style={{ rotate: useTransform(spin, (v) => Math.sin(v * 7) * 0.5) }} className="w-max">
            <Bus />
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}

/* ---------- 08:55 ERP, the register ---------- */

const CLASS = ['Aarav Sharma', 'Diya Menon', 'Imran Qureshi', 'Kavya Reddy', 'Lakshmi Nair', 'Manpreet Kaur', 'Neel Banerjee', 'Priya Iyer', 'Rohan Patil', 'Sana Sheikh'];

export function RegisterMoment({ dot }: { dot: string }) {
  const [away, setAway] = useState<string[]>(['Neel Banerjee']);
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: '0px 0px -20% 0px' });
  const present = CLASS.length - away.length;
  return (
    <section data-stop="2" className="py-[clamp(6rem,16vh,11rem)]">
      <div className="page-wrap grid items-center gap-12 lg:grid-cols-[1fr_1.15fr]">
        <Reveal className="text-ink">
          <Stamp time="08:55" label="School ERP" href="/erp" dot={dot} tone="dark" />
          <h2 className="mt-6 font-display text-[clamp(2.75rem,6.6vw,6.5rem)] font-extrabold leading-[0.94] tracking-[-0.04em]">
            First bell. <span className="block font-serif font-normal italic tracking-[-0.02em]">One register.</span>
          </h2>
          <p className="mt-6 max-w-[42ch] text-lg leading-relaxed">The class teacher marks it once. The office, the parent app and the day's totals all read that same page. Press a name: this one is yours to mark.</p>
        </Reveal>
        <div ref={ref} className="-rotate-1 rounded-[22px] bg-white p-5 shadow-[0_50px_90px_-44px_var(--ais-brand-transport-ink)] sm:p-7">
          <div className="flex items-baseline justify-between border-b-2 border-ink pb-3 text-ink">
            <p className="font-display text-2xl font-bold tracking-[-0.02em]">Class 5-B</p>
            <p aria-live="polite" className="font-mono text-sm tabular">
              {present} present, {away.length} absent
            </p>
          </div>
          <ul className="sm:columns-2 sm:gap-8">
            {CLASS.map((name, i) => {
              const isAway = away.includes(name);
              return (
                <li key={name} className="break-inside-avoid border-b border-ink/10">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={!isAway}
                    aria-label={`${name}, ${isAway ? 'absent' : 'present'}`}
                    onClick={() => setAway(isAway ? away.filter((n) => n !== name) : [...away, name])}
                    className="flex min-h-11 w-full items-center gap-3 rounded-lg py-1.5 text-left text-ink outline-none transition-colors hover:bg-ink/5 focus-visible:ring-2 focus-visible:ring-ink"
                  >
                    <span className="w-5 font-mono text-xs text-[var(--ais-color-text-muted)]">{i + 1}</span>
                    <span className={cn('flex-1 truncate text-[15px] font-medium', isAway && 'text-[var(--ais-color-semantic-danger)]')}>{name}</span>
                    <svg viewBox="0 0 24 24" className="size-6 shrink-0" aria-hidden="true">
                      {isAway ? (
                        <motion.path d="M7 7l10 10M17 7L7 17" fill="none" stroke="var(--ais-color-semantic-danger)" strokeWidth="2.6" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.25 }} />
                      ) : (
                        <motion.path
                          d="M4 13.5l5 5L20 6"
                          fill="none"
                          stroke="var(--ais-color-semantic-success)"
                          strokeWidth="2.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          initial={{ pathLength: 0 }}
                          animate={seen ? { pathLength: 1 } : { pathLength: 0 }}
                          transition={{ duration: 0.28, delay: seen ? i * 0.09 : 0 }}
                        />
                      )}
                    </svg>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ---------- 12:40 ERP, the money ---------- */

export function FeeMoment({ dot }: { dot: string }) {
  return (
    <section data-stop="3" className="relative py-[clamp(6rem,14vh,10rem)] text-ink">
      <div className="page-wrap">
        <Reveal>
          <Stamp time="12:40" label="School ERP" href="/erp" dot={dot} tone="dark" />
        </Reveal>
        <h2 className="mt-5 font-display text-[clamp(4.5rem,21vw,21rem)] font-extrabold leading-[0.84] tracking-[-0.06em] tabular">
          <span className="sr-only">In the lunch break, a parent pays </span>₹18,450
        </h2>
        <div className="mt-8 grid items-start gap-10 lg:grid-cols-[1fr_minmax(0,430px)]">
          <Reveal>
            <p className="max-w-[20ch] font-serif text-[clamp(2rem,4.2vw,3.75rem)] italic leading-[1.02] tracking-[-0.01em]">Paid in a lunch break, from any UPI app.</p>
            <ol className="mt-8 flex flex-wrap items-center gap-2 text-[15px] font-semibold" aria-label="Where the money goes">
              <li className="rounded-full bg-ink px-4 py-2.5 text-white">Parent</li>
              <li aria-hidden="true" className="font-mono">→</li>
              <li className="rounded-full border-2 border-ink px-4 py-2 ">Aggregator</li>
              <li aria-hidden="true" className="font-mono">→</li>
              <li className="rounded-full bg-ink px-4 py-2.5 text-white">School's own account</li>
            </ol>
            <p className="mt-5 max-w-[46ch] text-lg leading-relaxed">Part of a bill or all of it. The money splits at settlement and never rests with us.</p>
          </Reveal>
          <Reveal delay={0.1} className="rotate-1 drop-shadow-[0_24px_30px_rgb(0_0_0/0.22)]">
            <div className="home-torn bg-white px-6 py-8">
              <p className="text-center font-mono text-xs uppercase tracking-[0.16em] text-[var(--ais-color-text-muted)]">Receipt</p>
              <dl className="mt-4 space-y-2 font-mono text-sm">
                {[
                  ['Student', 'Kavya Reddy, 5-B'],
                  ['For', 'Term 2 tuition'],
                  ['Paid', '₹18,450.00'],
                  ['By', 'UPI, 12:40'],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 border-b border-dashed border-ink/20 pb-2">
                    <dt className="text-[var(--ais-color-text-muted)]">{k}</dt>
                    <dd className="text-right font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-center text-sm font-semibold text-[var(--ais-color-semantic-success)]">Posted to the ledger, and the audit trail</p>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ---------- 14:50 ERP, the proposal ---------- */

const REASONS = [
  { why: 'Two bills past due', pts: 34 },
  { why: 'Paid late last term', pts: 22 },
  { why: 'Reminder not opened', pts: 12 },
];

export function ProposalMoment({ dot }: { dot: string }) {
  const [state, setState] = useState<'open' | 'approved' | 'rejected'>('open');
  const score = REASONS.reduce((a, r) => a + r.pts, 0);
  return (
    <section data-stop="4" className="py-[clamp(6rem,16vh,11rem)]">
      <div className="page-wrap text-white">
        <Reveal>
          <Stamp time="14:50" label="School ERP" href="/erp" dot={dot} tone="light" />
          <h2 className="mt-6 max-w-[17ch] font-display text-[clamp(2.75rem,6.6vw,6.5rem)] font-extrabold leading-[0.94] tracking-[-0.04em]">
            It rains. The AI has a thought. <span className="font-serif font-normal italic tracking-[-0.02em]">It waits for you.</span>
          </h2>
        </Reveal>
        <Reveal delay={0.08}>
          <div className="mt-10 grid overflow-hidden rounded-[26px] bg-white text-ink shadow-[0_60px_110px_-50px_black] lg:grid-cols-[1.25fr_1fr]">
            <div className="p-6 sm:p-9">
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-[var(--ais-color-text-muted)]">Proposal, fee-default risk</p>
              <p className="mt-3 font-display text-[clamp(1.5rem,2.6vw,2.25rem)] font-bold leading-[1.1] tracking-[-0.025em]">Remind Mr. Vikram Joshi on WhatsApp at 18:30?</p>
              <ul className="mt-6">
                {REASONS.map((r) => (
                  <li key={r.why} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 border-t border-ink/10 py-2.5 text-[15px]">
                    <span>{r.why}</span>
                    <span className="font-mono text-sm font-semibold tabular">+{r.pts}</span>
                    <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-ink/10">
                      <motion.span className="rv block h-full origin-left rounded-full bg-[var(--home-orange)]" style={{ width: `${(r.pts / score) * 100}%` }} initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 0.9, ease: EASE }} />
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 flex justify-between border-t-2 border-ink pt-3 font-semibold">
                <span>Risk, the sum of its reasons</span>
                <span className="font-mono tabular">{score}</span>
              </p>
            </div>
            <div className="flex flex-col justify-between gap-8 bg-[color-mix(in_oklab,var(--ais-color-surface-ink)_8%,white)] p-6 sm:p-9">
              <div aria-live="polite">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div key={state} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.25 }}>
                    <p className="font-mono text-xs uppercase tracking-[0.14em] text-[var(--ais-color-text-muted)]">What has moved</p>
                    <p className="mt-2 font-serif text-[clamp(2rem,3.4vw,3rem)] italic leading-[1.02]">
                      {state === 'open' ? 'Nothing. Not until you say.' : state === 'approved' ? 'You said yes. Now it goes.' : 'You said no. Nothing went.'}
                    </p>
                    <p className="mt-3 text-[15px] leading-relaxed text-[var(--ais-color-text-secondary)]">
                      {state === 'open' ? 'The model wrote a proposal and nothing else. It has no way to touch marks, money or a child\'s record.' : state === 'approved' ? 'In the product your name goes on the audit trail beside it. This is only a demonstration: nothing was sent.' : 'In the product the proposal closes with your reason on it. This is only a demonstration: nothing was saved.'}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </div>
              {state === 'open' ? (
                <div className="flex flex-wrap gap-3">
                  <button type="button" onClick={() => setState('approved')} className="inline-flex h-12 items-center gap-2 rounded-full bg-cta px-6 font-semibold text-cta-foreground outline-none transition-[filter] hover:brightness-105 focus-visible:ring-[3px] focus-visible:ring-ink/50">
                    <Check className="size-5" /> Approve
                  </button>
                  <button type="button" onClick={() => setState('rejected')} className="inline-flex h-12 items-center gap-2 rounded-full border border-ink/25 px-6 font-semibold outline-none transition-colors hover:bg-ink/5 focus-visible:ring-[3px] focus-visible:ring-ink/50">
                    <X className="size-5" /> Reject
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setState('open')} className="inline-flex h-12 w-max items-center rounded-full border border-ink/25 px-6 font-semibold outline-none transition-colors hover:bg-ink/5 focus-visible:ring-[3px] focus-visible:ring-ink/50">
                  See it again
                </button>
              )}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- 16:30 Learn ---------- */

function LessonScreen() {
  return (
    <div className="flex h-full flex-col bg-[var(--ais-brand-learn-paper)] pt-9 text-[var(--ais-brand-learn-ink)]">
      <div className="relative mx-3 aspect-video overflow-hidden rounded-xl bg-[var(--ais-brand-learn-deep)]">
        <svg viewBox="0 0 240 135" className="size-full" aria-hidden="true">
          <g fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="66" cy="66" r="36" />
            <path d="M66 30v72M30 66h72" />
          </g>
          <path d="M66 66V30a36 36 0 0 1 36 36z" fill="var(--home-sun)" />
          <path d="M66 66h36a36 36 0 0 1-36 36z" fill="var(--home-sun)" />
          <text x="132" y="60" fill="white" fontSize="30" fontFamily="var(--font-serif)" fontStyle="italic">2/4</text>
          <text x="132" y="98" fill="white" fontSize="30" fontFamily="var(--font-serif)" fontStyle="italic">= 1/2</text>
        </svg>
      </div>
      <div className="px-4 pt-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--ais-brand-learn-base)]">Maths, Class 5</p>
        <p className="font-display text-lg font-bold leading-tight tracking-[-0.02em]">Fractions that are secretly the same</p>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--ais-brand-learn-base)]/15">
          <motion.div className="rv h-full origin-left rounded-full bg-[var(--ais-brand-learn-base)]" style={{ width: '62%' }} initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 1.4, ease: EASE }} />
        </div>
      </div>
      <ul className="mt-3 flex-1 space-y-1.5 px-3 text-[13px]">
        {[
          ['Cut the same roti', 'done'],
          ['Two quarters, one half', 'now'],
          ['Quick quiz', ''],
          ['Homework sheet', ''],
        ].map(([n, s]) => (
          <li key={n} className={cn('flex items-center justify-between rounded-lg px-2.5 py-2', s === 'now' ? 'bg-[var(--ais-brand-learn-base)] font-semibold text-white' : 'bg-white')}>
            {n}
            {s === 'done' ? <Check className="size-4" strokeWidth={3} /> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LessonMoment({ dot }: { dot: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const y = useTransform(p, [0, 1], reduce ? [0, 0] : [70, -70]);
  return (
    <section data-stop="5" className="overflow-hidden py-[clamp(6rem,14vh,10rem)] text-white">
      <div ref={ref} className="page-wrap grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,300px)]">
        <Reveal>
          <Stamp time="16:30" label="Learn" href="/learn" dot={dot} tone="light" />
          <h2 className="mt-6 font-serif text-[clamp(3.25rem,8.2vw,8.5rem)] italic leading-[0.92] tracking-[-0.02em]">
            The rain stops. Fractions, <span className="font-display font-extrabold not-italic tracking-[-0.05em]">at the kitchen table.</span>
          </h2>
        </Reveal>
        <motion.div style={{ y }} className="mx-auto">
          <Phone label="The Learn app playing a maths lesson on fractions, chapter two of four" className="w-[250px] rotate-2 sm:w-[280px]">
            <LessonScreen />
          </Phone>
        </motion.div>
        <Reveal delay={0.1} className="space-y-5">
          <div className="flex min-h-12 items-center gap-2 rounded-2xl bg-white px-4 py-3 text-[var(--ais-brand-learn-ink)] shadow-lg" aria-label="Search inside the lesson: denominator, found at 4 minutes 12 seconds" role="img">
            <Search aria-hidden="true" className="size-4 shrink-0" />
            <span className="flex-1 text-[15px] font-medium">denominator</span>
            <span className="font-mono text-xs font-semibold">04:12</span>
          </div>
          <p className="text-lg leading-relaxed">Chapters, a transcript to search, quizzes and homework. Her parent added her and paid. Children here never sign up on their own.</p>
          <p className="text-lg leading-relaxed text-white/90">The school's courses and the public ones, on one shelf.</p>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- 19:10 Vendor ---------- */

function Blazer() {
  return (
    <svg viewBox="0 0 160 170" className="mx-auto h-full max-h-[170px] w-auto" role="img" aria-label="A navy school blazer">
      <path d="M50 12 22 28 8 138l24 6 8-62 4 76h72l4-76 8 62 24-6L138 28 110 12 80 56z" fill="var(--ais-color-surface-ink)" />
      <path d="M50 12 64 8h32l14 4-30 44z" fill="white" />
      <path d="M50 12 44 42l12 12-8 8 32 42z" fill="color-mix(in oklab, var(--ais-color-surface-ink) 72%, black)" />
      <path d="M110 12l6 30-12 12 8 8-32 42z" fill="color-mix(in oklab, var(--ais-color-surface-ink) 72%, black)" />
      <path d="M80 56 72 44l8-6 8 6z" fill="var(--ais-color-semantic-danger)" />
      <path d="M100 76h20v18l-10 6-10-6z" fill="var(--home-sun)" />
      <circle cx="80" cy="118" r="3" fill="var(--home-sun)" />
      <circle cx="80" cy="136" r="3" fill="var(--home-sun)" />
    </svg>
  );
}

const STEPS = ['Parent pays', 'Held in escrow', 'Delivered to the school', 'Released to the seller'];

function Step({ p, i, label }: { p: MotionValue<number>; i: number; label: string }) {
  const at = 0.14 + i * 0.2;
  const on = useTransform(p, [at, at + 0.06], [0.28, 1]);
  return (
    <motion.li className="flex items-center gap-3 border-b border-white/15 py-3 text-[15px] font-medium text-white last:border-0" style={{ opacity: on }}>
      <Check aria-hidden="true" className="size-4 text-[var(--ais-brand-vendor-look-cta)]" strokeWidth={3} /> {label}
    </motion.li>
  );
}

export function ShopMoment({ dot }: { dot: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const [size, setSize] = useState('32');
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 88%', 'end 62%'] });
  const p = useTransform(scrollYProgress, (v) => (reduce ? 1 : v));
  const across = useTransform(p, [0.08, 0.86], [0, 1]);
  return (
    <section data-stop="6" className="py-[clamp(6rem,16vh,11rem)] text-white">
      <div className="page-wrap">
        <Reveal className="lg:text-center">
          <div className="lg:flex lg:justify-center">
            <Stamp time="19:10" label="Vendor" href="/vendor" dot={dot} tone="light" />
          </div>
          <h2 className="mx-auto mt-6 max-w-[20ch] font-display text-[clamp(2.75rem,6.6vw,6.5rem)] font-extrabold leading-[0.94] tracking-[-0.04em]">
            A blazer is bought. <span className="block font-serif font-normal italic tracking-[-0.02em]">A seller gets paid.</span>
          </h2>
        </Reveal>
        <div ref={ref} className="mt-12 grid items-stretch lg:grid-cols-[1fr_140px_1fr]">
          <div className="rounded-[26px] bg-white p-5 text-[var(--ais-brand-vendor-ink)] shadow-[0_50px_100px_-50px_black] sm:p-7">
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-[var(--ais-color-text-muted)]">The school's store, for a parent</p>
            <div className="mt-4 grid items-center gap-5 sm:grid-cols-[150px_1fr]">
              <div className="h-[170px] rounded-2xl bg-[var(--ais-brand-vendor-paper)] p-3">
                <Blazer />
              </div>
              <div>
                <p className="font-display text-2xl font-bold leading-tight tracking-[-0.02em]">School blazer, Classes 5 to 8</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular">₹1,240</p>
                <div role="radiogroup" aria-label="Size" className="mt-3 flex gap-1.5">
                  {['28', '30', '32', '34'].map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={size === s}
                      onClick={() => setSize(s)}
                      className={cn('size-11 rounded-xl border text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--ais-brand-vendor-base)]', size === s ? 'border-[var(--ais-brand-vendor-base)] bg-[var(--ais-brand-vendor-base)] text-white' : 'border-black/15 hover:bg-black/5')}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-sm text-[var(--ais-color-text-secondary)]">Size {size} for Sana, Class 5-B</p>
              </div>
            </div>
          </div>

          <div aria-hidden="true" className="relative hidden items-center lg:flex">
            <svg viewBox="0 0 140 40" className="w-full overflow-visible">
              <path d="M0 20h140" stroke="white" strokeOpacity=".28" strokeWidth="10" strokeLinecap="round" />
              <motion.path d="M0 20h140" stroke="var(--ais-brand-vendor-look-cta)" strokeWidth="10" strokeLinecap="round" style={{ pathLength: across }} />
            </svg>
          </div>
          <div aria-hidden="true" className="relative mx-auto h-14 w-2.5 overflow-hidden rounded-full bg-white/25 lg:hidden">
            <motion.div className="h-full origin-top bg-[var(--ais-brand-vendor-look-cta)]" style={{ scaleY: across }} />
          </div>

          <div className="rounded-[26px] bg-[color-mix(in_oklab,var(--ais-brand-vendor-look-hero-from)_86%,black)] p-5 shadow-[0_50px_100px_-50px_black] ring-1 ring-white/15 sm:p-7">
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-white/70">The seller's payouts, Meenakshi Uniforms</p>
            <ol className="mt-3">
              {STEPS.map((label, i) => (
                <Step key={label} p={p} i={i} label={label} />
              ))}
            </ol>
          </div>
        </div>
        <Reveal>
          <p className="mx-auto mt-10 max-w-[56ch] text-lg leading-relaxed lg:text-center">One catalogue we run, and sellers who pass KYC before they sell. The parent shops from their own school's store. The seller's money stays in escrow until the goods have arrived.</p>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- 21:00 Careers ---------- */

function Typed({ text }: { text: string }) {
  return (
    <motion.span
      aria-label={text}
      role="text"
      initial="off"
      whileInView="on"
      viewport={{ once: true, margin: '0px 0px -25% 0px' }}
      variants={{ off: {}, on: { transition: { staggerChildren: 0.032 } } }}
    >
      {text.split(' ').map((word, w, words) => (
        <span key={w} aria-hidden="true" className="inline-block whitespace-pre">
          {[...word, ...(w < words.length - 1 ? [' '] : [])].map((c, i) => (
            <motion.span key={i} className="rv" variants={{ off: { opacity: 0 }, on: { opacity: 1 } }} transition={{ duration: 0.01 }}>
              {c}
            </motion.span>
          ))}
        </span>
      ))}
    </motion.span>
  );
}

export function VacancyMoment({ dot }: { dot: string }) {
  return (
    <section data-stop="7" className="min-h-[100svh] py-[clamp(7rem,18vh,12rem)] text-white">
      <div className="page-wrap">
        <Reveal>
          <Stamp time="21:00" label="Careers" href="/careers" dot={dot} tone="light" note="Posting: coming" />
          <p className="mt-6 text-lg">One lit window. The principal has one more thing to do.</p>
        </Reveal>
        <h2 className="mt-5 font-display text-[clamp(2.75rem,8.6vw,9rem)] font-extrabold leading-[0.95] tracking-[-0.045em]">
          <span className="font-serif font-normal italic tracking-[-0.02em]">Wanted:</span> <Typed text="PGT Physics, CBSE, from June." />
        </h2>
        <Reveal delay={0.1}>
          <div className="mt-10 grid max-w-[960px] gap-8 sm:grid-cols-[minmax(0,380px)_1fr] sm:items-center">
            <div className="rounded-2xl bg-white p-5 text-[var(--ais-brand-careers-ink)] shadow-[0_40px_80px_-40px_black]">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ais-color-text-muted)]">Job board, sample listing</p>
              <p className="mt-1.5 font-display text-2xl font-bold tracking-[-0.02em]">PGT Physics</p>
              <p className="text-sm text-[var(--ais-color-text-secondary)]">Senior secondary, full time, Pune</p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-xs font-semibold">
                {['CBSE', 'M.Sc + B.Ed', '5+ years'].map((c) => (
                  <span key={c} className="rounded-full bg-[var(--ais-brand-careers-paper)] px-2.5 py-1">
                    {c}
                  </span>
                ))}
              </div>
            </div>
            <p className="max-w-[44ch] text-lg leading-relaxed">The careers portal is up: the board, the job page, a teacher's profile and application. Posting from the school's console is what we are building now, so tonight's vacancy is a picture of what comes next.</p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/** The close: the clock in the sky has rolled through midnight. */
export function Close({ children }: { children: ReactNode }) {
  return (
    <section data-stop="9" className="min-h-[100svh] pb-[clamp(9rem,25vh,15rem)] pt-[min(36vw,47vh)] text-white sm:pt-[min(33vw,47vh)]">
      <div className="page-wrap">
        <h2 className="font-display text-[clamp(2.25rem,5vw,5rem)] font-extrabold leading-[1] tracking-[-0.04em]">
          <WordsUp text="Tomorrow starts early." /> <span className="block font-serif font-normal italic tracking-[-0.02em]">Let's get your school ready.</span>
        </h2>
        {children}
      </div>
    </section>
  );
}
