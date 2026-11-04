'use client';

import { AnimatePresence, motion, useInView } from 'framer-motion';
import { useCalm } from './calm.ts';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button } from '../../ui/button.tsx';
import { EASE, Reveal } from '../../ui/motion.tsx';
import { Guilloche, Stamp } from './paper.tsx';

/**
 * KYC as a passport being stamped (ADR-0022's state machine: draft, submitted,
 * under review, approved or rejected with a reason). Purely an illustration:
 * pressing a stamp moves this drawing and saves nothing.
 */
const STEPS = [
  { key: 'draft', tab: 'Draft', stamp: 'Draft', tone: 'violet', at: 'left-[6%] top-[6%]', rot: -9, says: 'Sign up, then fill in your GSTIN, the PAN it carries, your categories and the current account your payouts go to.' },
  { key: 'submitted', tab: 'Submitted', stamp: 'Submitted', tone: 'ember', at: 'right-[4%] top-[26%]', rot: 7, says: 'You send it in. Until a reviewer picks it up, you can withdraw it and change anything.' },
  { key: 'review', tab: 'Under review', stamp: 'In review', tone: 'violet', at: 'left-[8%] top-[48%]', rot: 5, says: 'Whoever entered your details can never be the one to approve them. A second pair of eyes, every time.' },
  { key: 'approved', tab: 'Approved', stamp: 'Approved', tone: 'mint', at: 'right-[5%] bottom-[8%]', rot: -12, says: 'Then schools approve you one by one, and each picks which of your SKUs its parents can buy at each campus.' },
] as const;

const PARTICULARS: [string, string][] = [
  ['Legal name', 'Sri Lakshmi Garments'],
  ['GSTIN', '33AAAAA0000A1Z5'],
  ['PAN', 'AAAAA0000A'],
  ['Sells', 'Uniforms'],
  ['Account holder', 'Sri Lakshmi Garments'],
  ['IFSC', 'SAMP0001234'],
  ['Account', 'ending 4821'],
];

export function Passport({ signUp }: { signUp: string }) {
  const [at, setAt] = useState(0);
  const [refused, setRefused] = useState(false);
  const step = STEPS[at]!;
  const reduce = useCalm();
  const book = useRef<HTMLDivElement>(null);
  const inView = useInView(book, { once: true, amount: 0.5 });
  const touched = useRef(false);
  const press = (i: number, no = false) => {
    touched.current = true;
    setAt(i);
    setRefused(no);
  };

  // The stamps come down once by themselves, the first time the book is seen.
  useEffect(() => {
    if (!inView) return;
    if (reduce) {
      if (!touched.current) setAt(STEPS.length - 1);
      return;
    }
    const timer = setInterval(() => {
      if (touched.current) return clearInterval(timer);
      setAt((n) => {
        if (n >= STEPS.length - 1) clearInterval(timer);
        return Math.min(n + 1, STEPS.length - 1);
      });
    }, 1100);
    return () => clearInterval(timer);
  }, [inView, reduce]);

  return (
    <section className="vendor-graph relative isolate overflow-hidden py-20 text-white sm:py-28" aria-labelledby="passport-title">
      <Guilloche className="absolute -right-[16%] bottom-[-34%] -z-10 w-[900px] text-white/10" />
      <div className="page-wrap grid gap-12 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] lg:items-center lg:gap-16">
        <Reveal>
          <p className="font-mono text-[12px] uppercase tracking-[0.14em] text-cta">Getting in</p>
          <h2 id="passport-title" className="mt-4 font-display text-[clamp(2.75rem,6vw,5.5rem)] font-extrabold leading-[0.92] tracking-[-0.03em]">
            Your passport to the school gate.
          </h2>
          <p className="mt-5 max-w-md text-[17px] leading-relaxed text-white/80">You sign yourself up, then pass KYC once. Nothing sells until it is approved. Press through it.</p>

          <div role="group" aria-label="KYC steps" className="mt-7 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
            {STEPS.map((s, i) => (
              <button
                key={s.key}
                type="button"
                aria-pressed={at === i}
                onClick={() => press(i)}
                className={cn(
                  'min-h-12 border px-3 text-left font-mono text-[13px] font-bold transition-colors',
                  at === i ? 'border-cta bg-cta text-cta-foreground' : i < at ? 'border-white/55 text-white' : 'border-dashed border-white/40 text-white/80 hover:border-white',
                )}
              >
                <span aria-hidden="true" className="mr-1.5 opacity-70">
                  {i + 1}
                </span>
                {s.tab}
              </button>
            ))}
          </div>
          <div aria-live="polite" className="mt-4 min-h-[6.5rem] text-[16px] leading-relaxed text-white/85">
            {refused ? (
              <p>
                Rejected comes with the reason, in words. You correct it and resubmit: it returns to draft, and nothing is lost. Here, the name on the GSTIN did not match the PAN.
              </p>
            ) : (
              <p>{step.says}</p>
            )}
            <div className="mt-2 flex flex-wrap gap-x-5">
              {at > 0 && !refused ? (
                <button type="button" onClick={() => press(at, true)} className="inline-flex min-h-11 items-center gap-1.5 font-mono text-[13px] text-white underline underline-offset-4">
                  What if it is refused?
                </button>
              ) : null}
              {refused ? (
                <button
                  type="button"
                  onClick={() => press(0)}
                  className="inline-flex min-h-11 items-center gap-1.5 font-mono text-[13px] text-white underline underline-offset-4"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" /> Back to draft
                </button>
              ) : null}
            </div>
          </div>
          <Button asChild size="lg" className="mt-3">
            <a href={signUp}>
              Start your KYC <ArrowRight />
            </a>
          </Button>
        </Reveal>

        {/* The open booklet. */}
        <Reveal delay={0.1}>
          <div
            ref={book}
            role="img"
            aria-label={`A passport open at its stamps. Reached so far: ${STEPS.slice(0, at + 1)
              .map((s) => s.tab)
              .join(', ')}${refused ? '. Stamped rejected, with a reason' : ''}.`}
            className="rounded-[18px] bg-[color-mix(in_oklab,var(--hero-from)_65%,black)] p-2 shadow-[0_50px_80px_-30px_rgb(0_0_0/0.8)] sm:p-3"
          >
            <div className="grid grid-cols-1 overflow-hidden rounded-[10px] sm:grid-cols-2">
              <div className="vendor-paper relative border-b-2 border-dashed border-ink/25 px-5 py-6 sm:border-b-0 sm:border-r-2">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink/70">Seller passport, an illustration</p>
                <p className="mt-1 font-display text-[24px] font-extrabold tracking-[-0.03em]">Particulars</p>
                <dl className="mt-3 space-y-1.5">
                  {PARTICULARS.map(([k, v]) => (
                    <div key={k} className="border-b border-ink/15 pb-1">
                      <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink/65">{k}</dt>
                      <dd className="font-mono text-[13px] font-bold">{v}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 font-mono text-[10.5px] leading-snug text-ink/70">We keep only the last four digits. The full number goes to the aggregator.</p>
              </div>
              <div className="vendor-paper relative min-h-[390px] overflow-hidden">
                <Guilloche className="absolute -right-[30%] -top-[20%] w-[130%] text-primary/15" />
                <p className="absolute left-4 top-3 font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink/70">Stamps</p>
                <AnimatePresence>
                  {STEPS.slice(0, at + 1).map((s) => (
                    <motion.div
                      key={s.key}
                      className={cn('rv absolute', s.at)}
                      initial={{ opacity: 0, scale: 2.4 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.26, ease: EASE }}
                    >
                      <Stamp tone={s.tone} rotate={s.rot} className="text-[24px] sm:text-[26px]" sub="Seller KYC">
                        {s.stamp}
                      </Stamp>
                    </motion.div>
                  ))}
                  {refused ? (
                    <motion.div
                      key="refused"
                      className="rv absolute inset-x-[10%] bottom-[16%] text-center"
                      initial={{ opacity: 0, scale: 2.4 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.26, ease: EASE }}
                    >
                      <Stamp tone="ember" rotate={-6} className="bg-[color-mix(in_oklab,var(--cover5-from)_7%,white)] text-[30px]" sub="Name does not match PAN">
                        Rejected
                      </Stamp>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
