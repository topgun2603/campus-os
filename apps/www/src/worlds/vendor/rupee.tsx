'use client';

import {
  motion,
  useMotionValue,
  useMotionValueEvent,
  useScroll,
  useTransform,
  type MotionValue,
} from 'framer-motion';
import { useCalm } from './calm.ts';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Coin, Guilloche, Line, ORDER, Rule, Sheet, Stamp } from './paper.tsx';

const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * The page's one idea. A dashed track drawn in real pixels, a mint line drawn
 * along it by scroll, and a coin riding the head of the line. Paths are built
 * from the measured box, so strokes stay even at any width.
 */
function Track({
  d,
  progress,
  width = 5,
  color = 'var(--cta)',
  coin,
  coinTone = 'mint',
  coinSize = 54,
  className,
}: {
  d: (w: number, h: number) => string;
  progress: MotionValue<number>;
  width?: number;
  color?: string;
  coin?: boolean;
  coinTone?: 'mint' | 'pale';
  coinSize?: number;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const path = useRef<SVGPathElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 1000 });
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const spin = useTransform(progress, [0, 1], [-20, 340]);
  const seen = useTransform(progress, [0, 0.015], [0, 1]);

  const place = (p: number) => {
    const el = path.current;
    if (!el) return;
    const at = el.getPointAtLength(el.getTotalLength() * Math.min(1, Math.max(0, p)));
    x.set(at.x);
    y.set(at.y);
  };

  useIso(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useIso(() => place(progress.get()), [size.w, size.h]);
  useMotionValueEvent(progress, 'change', place);

  const shape = d(size.w, size.h);
  return (
    <div ref={box} aria-hidden="true" className={cn('pointer-events-none absolute inset-0', className)}>
      <svg className="absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" fill="none">
        <path d={shape} stroke="white" strokeOpacity="0.28" strokeWidth={Math.max(1.5, width / 2.5)} strokeDasharray="2 9" strokeLinecap="round" />
        <motion.path ref={path} d={shape} stroke={color} strokeWidth={width} strokeLinecap="round" style={{ pathLength: progress }} />
      </svg>
      {coin ? (
        <motion.div className="absolute left-0 top-0" style={{ x, y, opacity: seen }}>
          <motion.div style={{ rotate: spin, marginLeft: -coinSize / 2, marginTop: -coinSize / 2 }}>
            <Coin size={coinSize} tone={coinTone} className="drop-shadow-[0_6px_14px_rgb(0_0_0/0.5)]" />
          </motion.div>
        </motion.div>
      ) : null}
    </div>
  );
}

function Kicker({ n, children }: { n: string; children: ReactNode }) {
  return (
    <p className="font-mono text-[12px] uppercase tracking-[0.14em] text-cta">
      {n} <span className="text-white/80">{children}</span>
    </p>
  );
}

/* ------------------------------------------------------ 01: the parent pays */

function Paid({ reduce }: { reduce: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 62%', 'end 62%'] });
  const still = useMotionValue(1);
  return (
    <section ref={ref} id="the-order" className="relative scroll-mt-20" aria-label="The parent pays">
      <Track
        progress={reduce ? still : scrollYProgress}
        coin
        d={(w, h) =>
          w < 768
            ? `M ${w * 0.86} 0 C ${w * 0.95} ${h * 0.2}, ${w * 0.92} ${h * 0.5}, ${w * 0.88} ${h * 0.7} S ${w * 0.5} ${h * 0.86}, ${w * 0.5} ${h}`
            : `M ${w * 0.76} 0 C ${w * 0.76} ${h * 0.24}, ${w * 0.86} ${h * 0.3}, ${w * 0.82} ${h * 0.52} S ${w * 0.32} ${h * 0.7}, ${w * 0.27} ${h}`
        }
      />
      <div className="page-wrap relative grid min-h-[92vh] items-start gap-8 py-16 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] md:py-20">
        <div>
          <Kicker n="01">Paid</Kicker>
          <h2 className="mt-4 max-w-[12ch] font-display text-[clamp(2.75rem,6.4vw,6rem)] font-extrabold leading-[0.92] tracking-[-0.03em] text-white">
            Monday night, a parent buys a uniform set.
          </h2>
          <p className="mt-5 max-w-md pr-14 text-[17px] leading-relaxed text-white/80 md:pr-0">
            UPI, card or netbanking, at the school’s own store. Paid upfront, in full. There is no invoice for you to chase, because the money moved first.
          </p>
        </div>
        <Sheet className="relative z-10 mt-2 w-full max-w-[290px] rotate-[-3deg] justify-self-start md:mt-[7vh]" inner="px-5 py-6">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink/70">UPI payment</p>
          <p className="tabular mt-1 font-display text-[44px] font-extrabold leading-none tracking-[-0.026em]">₹{ORDER.total.split('.')[0]}</p>
          <Rule className="my-3" />
          <Line label="To" value="School store" />
          <Line label="For" value="Uniform set" />
          <Line label="Order" value={ORDER.no} />
          <Line label="Status" value="Success" strong />
        </Sheet>
      </div>
    </section>
  );
}

/* ---------------------------------------------- 02-04: the vault waits, the carton moves */

const ORDER_STEPS = ['paid', 'accepted', 'shipped'];
const MONEY_STEPS = ['held', 'released'];

function Vault({ dial, stage }: { dial: MotionValue<number> | number; stage: number }) {
  const released = stage >= 3;
  return (
    <svg viewBox="0 0 320 320" className="size-full" role="img" aria-label={released ? 'The escrow vault, opened.' : 'The escrow vault, holding the rupee.'}>
      <defs>
        <radialGradient id="vault-door" cx="38%" cy="30%" r="80%">
          <stop offset="0" stopColor="color-mix(in oklab, var(--hero-to) 60%, white)" />
          <stop offset="1" stopColor="var(--hero-from)" />
        </radialGradient>
      </defs>
      <circle cx="160" cy="160" r="156" fill="color-mix(in oklab, var(--hero-from) 70%, black)" />
      <circle cx="160" cy="160" r="146" fill="url(#vault-door)" stroke="white" strokeOpacity="0.35" />
      {Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2;
        return <circle key={i} cx={160 + 131 * Math.cos(a)} cy={160 + 131 * Math.sin(a)} r="4.5" fill="white" fillOpacity="0.55" />;
      })}
      <circle cx="160" cy="160" r="113" fill="none" stroke="white" strokeOpacity="0.22" strokeDasharray="3 7" />
      <motion.g style={{ rotate: dial, originX: '160px', originY: '160px' }}>
        <circle cx="160" cy="160" r="100" fill="none" stroke="var(--cta)" strokeWidth="3" strokeDasharray="4 12" />
        {[0, 60, 120, 180, 240, 300].map((deg) => (
          <rect key={deg} x="154" y="52" width="12" height="42" rx="6" fill="white" fillOpacity="0.85" transform={`rotate(${deg} 160 160)`} />
        ))}
      </motion.g>
      <circle cx="160" cy="160" r="62" fill="color-mix(in oklab, var(--hero-from) 60%, black)" stroke={released ? 'var(--cta)' : 'white'} strokeOpacity={released ? 1 : 0.5} strokeWidth="3" />
    </svg>
  );
}

function Chips({ label, steps, at }: { label: string; steps: string[]; at: number }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11.5px]">
      <span className="w-[3.25rem] flex-none uppercase tracking-[0.1em] text-white/70">{label}</span>
      {steps.map((s, i) => (
        <span
          key={s}
          className={cn(
            'border px-1.5 py-0.5 transition-colors duration-300',
            i === at ? 'border-cta bg-cta font-bold text-cta-foreground' : i < at ? 'border-white/45 text-white/75' : 'border-dashed border-white/30 text-white/60',
          )}
        >
          {s}
        </span>
      ))}
    </div>
  );
}

function EscrowSlip() {
  return (
    <Sheet inner="px-5 py-6">
      <p className="font-display text-[20px] font-extrabold tracking-[-0.03em]">Escrow slip</p>
      <p className="font-mono text-[11px] text-ink/70">{ORDER.no}</p>
      <Rule className="my-3" />
      <Line label="Your leg" value="on hold" strong />
      <Line label="Commission and its GST" value="its own leg" />
      <Rule />
      <Line label="The two legs sum to" value={`₹${ORDER.total}`} />
      <Line label="Held by" value="the aggregator" />
      <Line label="Rests with the platform" value="nothing" strong />
    </Sheet>
  );
}

function PackingSlip() {
  return (
    <Sheet inner="px-5 py-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-display text-[20px] font-extrabold tracking-[-0.03em]">Packing slip</p>
          <p className="font-mono text-[11px] text-ink/70">
            {ORDER.no}, {ORDER.school}
          </p>
        </div>
        <Stamp tone="violet" rotate={7} className="text-[17px]">
          Accepted
        </Stamp>
      </div>
      <Rule className="my-3" />
      {ORDER.lines.map((l) => (
        <Line key={l.name} label={`${l.qty} x ${l.name}`} value={`HSN ${l.hsn}`} />
      ))}
      <Rule />
      <div className="font-mono text-[12.5px] leading-[1.85]">
        <p>Ship to: Meenakshi R.</p>
        <p>98xxx xxx12, Madurai 625 002</p>
        <p>
          Child: <span aria-hidden="true" className="vendor-redact px-1">xxxxxxxxxxxx</span>
          <span className="sr-only">not shown to you</span>
        </p>
        <p>
          Class: <span aria-hidden="true" className="vendor-redact px-1">xxxxx</span>
          <span className="sr-only">not shown to you</span>
        </p>
      </div>
    </Sheet>
  );
}

function CartonLabel() {
  return (
    <div className="drop-shadow-[0_24px_30px_rgb(10_2_40/0.45)]">
      <div className="vendor-kraft rounded-[4px] border-2 border-dashed border-ink/40 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-[26px] font-extrabold leading-none tracking-[-0.03em]">This way up</p>
            <p className="mt-1.5 font-mono text-[11.5px] text-ink/80">From Tiruppur, to Madurai 625 002</p>
          </div>
          <Stamp tone="violet" rotate={-6} className="text-[19px]">
            Shipped
          </Stamp>
        </div>
        <div aria-hidden="true" className="vendor-barcode mt-4 h-14 w-full" />
        <p className="mt-1.5 font-mono text-[11.5px] tracking-[0.14em]">AWB 7741 0092 3316</p>
      </div>
    </div>
  );
}

const WORDS: { n: string; k: string; title: string; body: string }[] = [
  { n: '02', k: 'Held', title: 'The money waits. It is not ours.', body: 'A payment aggregator holds it, on hold in your own linked account. Funds never rest with the platform.' },
  { n: '03', k: 'Accepted', title: 'You accept. It keeps waiting.', body: 'You see the lines, the delivery details and your leg. Not the child, not the class, not an unpaid order.' },
  { n: '04', k: 'Shipped', title: 'You ship. That is the key.', body: 'Marking it shipped is your own act, and it is what lifts the hold. Nobody at the platform decides when you are paid.' },
];

function Hold({ reduce }: { reduce: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const [stage, setStage] = useState(0);
  useMotionValueEvent(p, 'change', (v) => setStage(v < 0.3 ? 0 : v < 0.62 ? 1 : v < 0.84 ? 2 : 3));

  const dial = useTransform(p, [0, 1], [0, 300]);
  const stampHeld = useTransform(p, [0.02, 0.09, 0.8, 0.86], [0, 1, 1, 0]);
  const stampHeldS = useTransform(p, [0.02, 0.09], [2.2, 1]);
  const stampFree = useTransform(p, [0.84, 0.9], [0, 1]);
  const stampFreeS = useTransform(p, [0.84, 0.9], [2.2, 1]);
  const coinY = useTransform(p, [0.9, 1], ['0%', '330%']);
  const coinO = useTransform(p, [0.97, 1], [1, 0]);
  const coinWobble = useTransform(p, [0, 0.3, 0.6, 0.9], [0, 8, -8, 0]);
  const slipO = useTransform(p, [0.26, 0.34], [0, 1]);
  const slipY = useTransform(p, [0.26, 0.36], [90, 0]);
  const slipBack = useTransform(p, [0.58, 0.68], [1, 0.93]);
  const slipR = useTransform(p, [0.26, 0.36, 0.58, 0.68], [5, -2, -2, -5]);
  const slipDim = useTransform(p, [0.58, 0.68], [0, -46]);
  const boxO = useTransform(p, [0.58, 0.66], [0, 1]);
  const boxY = useTransform(p, [0.58, 0.68], [110, 40]);
  const line0 = useTransform(p, [0.24, 0.3], [1, 0]);
  const line1 = useTransform(p, [0.26, 0.32, 0.56, 0.62], [0, 1, 1, 0]);
  const line2 = useTransform(p, [0.6, 0.66], [0, 1]);
  const lines = [line0, line1, line2];

  if (reduce) {
    return (
      <section aria-label="Escrow holds the money while you accept and ship" className="page-wrap grid gap-10 py-16 md:grid-cols-2">
        <div className="relative mx-auto w-full max-w-[320px]">
          <Vault dial={300} stage={3} />
          <div className="absolute inset-0 grid place-items-center">
            <Coin size={92} />
          </div>
        </div>
        <div className="space-y-8">
          {WORDS.map((w) => (
            <div key={w.n}>
              <Kicker n={w.n}>{w.k}</Kicker>
              <h3 className="mt-2 font-display text-[32px] font-extrabold leading-tight tracking-[-0.026em] text-white">{w.title}</h3>
              <p className="mt-2 max-w-md text-[16px] leading-relaxed text-white/80">{w.body}</p>
            </div>
          ))}
          <PackingSlip />
          <CartonLabel />
        </div>
      </section>
    );
  }

  return (
    <section ref={ref} className="relative h-[360vh]" aria-label="Escrow holds the money while you accept and ship">
      <div className="sticky top-0 flex h-dvh items-center overflow-hidden pt-16">
        <div className="page-wrap grid h-full max-h-[780px] grid-rows-[auto_minmax(0,1fr)] gap-3 py-3 md:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] md:grid-rows-1 md:items-center md:gap-10 md:py-0">
          {/* The vault: stays still, as the money does. */}
          <div className="flex items-center gap-4 md:block">
            <div className="relative aspect-square w-[118px] flex-none md:mx-auto md:w-full md:max-w-[min(430px,56vh)]">
              <Vault dial={dial} stage={stage} />
              <div className="absolute inset-0 grid place-items-center">
                <motion.div style={{ y: coinY, opacity: coinO, rotate: coinWobble }} className="size-[34%]">
                  <Coin size={140} className="size-full" />
                </motion.div>
              </div>
              <motion.div className="absolute -right-3 top-[8%] origin-center md:right-[-4%] md:top-[12%]" style={{ opacity: stampHeld, scale: stampHeldS }}>
                <Stamp tone="white" rotate={-11} className="bg-hero-from text-[15px] md:text-[34px]" sub="escrow">
                  Held
                </Stamp>
              </motion.div>
              <motion.div className="absolute -right-3 top-[8%] md:right-[-6%] md:top-[12%]" style={{ opacity: stampFree, scale: stampFreeS }}>
                <Stamp tone="glow" rotate={8} className="bg-hero-from text-[13px] md:text-[32px]" sub="your leg">
                  Released
                </Stamp>
              </motion.div>
            </div>
            <div className="min-w-0 space-y-2 md:mx-auto md:mt-5 md:max-w-[430px]">
              <Chips label="Order" steps={ORDER_STEPS} at={Math.min(stage, 2)} />
              <Chips label="Money" steps={MONEY_STEPS} at={stage >= 3 ? 1 : 0} />
            </div>
          </div>

          {/* The carton: everything that moves while the money sits. */}
          <div className="relative flex min-h-0 flex-col md:h-full md:justify-center">
            <div className="relative h-[176px] flex-none sm:h-[190px] md:h-[210px]">
              {WORDS.map((w, i) => (
                <motion.div key={w.n} className={cn('absolute inset-x-0 top-0', i > 0 && 'rv')} style={{ opacity: lines[i]! }}>
                  <Kicker n={w.n}>{w.k}</Kicker>
                  <h3 className="mt-2 font-display text-[clamp(1.85rem,3.9vw,3.4rem)] font-extrabold leading-[0.98] tracking-[-0.026em] text-white">{w.title}</h3>
                  <p className="mt-2 max-w-md text-[15px] leading-snug text-white/80 sm:text-[17px]">{w.body}</p>
                </motion.div>
              ))}
            </div>
            <div className="relative mx-auto mt-2 w-full max-w-[440px] flex-1 md:flex-none md:min-h-[390px]">
              <motion.div className="absolute inset-x-0 top-0 rotate-[-1.5deg]" style={{ opacity: line0 }}>
                <EscrowSlip />
              </motion.div>
              <motion.div className="rv absolute inset-x-0 top-0" style={{ opacity: slipO, y: slipY, rotate: slipR, scale: slipBack, translateY: slipDim }}>
                <PackingSlip />
              </motion.div>
              <motion.div className="rv absolute inset-x-1 top-0 rotate-[2deg]" style={{ opacity: boxO, y: boxY }}>
                <CartonLabel />
              </motion.div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------- 05-06: delivered, then the split */

function Split({ reduce }: { reduce: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 60%', 'end 92%'] });
  const stillOne = useMotionValue(1);
  const p = reduce ? stillOne : scrollYProgress;
  const trunk = useTransform(p, [0, 0.52], [0, 1]);
  const lane = useTransform(p, [0.52, 0.94], [0, 1]);
  const payO = useTransform(p, [0.88, 0.96], [reduce ? 1 : 0.35, 1]);
  const payY = useTransform(p, [0.88, 0.96], [reduce ? 0 : 26, 0]);
  const payS = useTransform(p, [0.9, 0.96], [reduce ? 1 : 2.2, 1]);
  const payStamp = useTransform(p, [0.9, 0.96], [reduce ? 1 : 0, 1]);
  const jx = (w: number) => (w < 768 ? w * 0.5 : w * 0.5);
  const jy = (w: number, h: number) => (w < 768 ? h * 0.47 : h * 0.47);

  return (
    <section ref={ref} className="relative isolate h-[1180px] md:h-[1220px]" aria-labelledby="split-title">
      <Guilloche className="absolute -left-[16%] top-[2%] -z-10 hidden w-[640px] text-cta/15 md:block" />
      {/* The trunk comes down from the vault. */}
      <Track
        progress={trunk}
        coin
        d={(w, h) => (w < 768 ? `M ${w * 0.17} 0 C ${w * 0.17} ${h * 0.22}, ${w * 0.5} ${h * 0.3}, ${jx(w)} ${jy(w, h)}` : `M ${w * 0.27} 0 C ${w * 0.27} ${h * 0.26}, ${w * 0.5} ${h * 0.2}, ${jx(w)} ${jy(w, h)}`)}
      />
      {/* Your share: the fat lane. */}
      <Track
        progress={lane}
        coin
        width={13}
        coinSize={70}
        d={(w, h) => (w < 768 ? `M ${jx(w)} ${jy(w, h)} C ${w * 0.5} ${h * 0.58}, ${w * 0.22} ${h * 0.6}, ${w * 0.28} ${h * 0.71}` : `M ${jx(w)} ${jy(w, h)} C ${w * 0.5} ${h * 0.6}, ${w * 0.28} ${h * 0.58}, ${w * 0.3} ${h * 0.69}`)}
      />
      {/* The commission: the thin lane. */}
      <Track
        progress={lane}
        coin
        width={4}
        coinTone="pale"
        coinSize={34}
        color="var(--mint)"
        d={(w, h) => (w < 768 ? `M ${jx(w)} ${jy(w, h)} C ${w * 0.5} ${h * 0.58}, ${w * 0.8} ${h * 0.6}, ${w * 0.76} ${h * 0.71}` : `M ${jx(w)} ${jy(w, h)} C ${w * 0.5} ${h * 0.58}, ${w * 0.76} ${h * 0.55}, ${w * 0.76} ${h * 0.69}`)}
      />

      <div className="page-wrap relative grid h-full grid-rows-[47%_24%_29%]">
        {/* Delivered */}
        <div className="relative pt-14 md:pt-20">
          <div className="ml-auto max-w-[min(100%,540px)] pl-14 md:pl-0">
            <Kicker n="05">Delivered</Kicker>
            <p className="mt-3 font-display text-[clamp(1.85rem,3.9vw,3.4rem)] font-extrabold leading-[0.98] tracking-[-0.026em] text-white">Madurai signs for the carton.</p>
            <p className="mt-3 max-w-md text-[16px] leading-relaxed text-white/80">Your leg is already on its way. It settles on the aggregator’s next cycle, and that is the moment it splits.</p>
            <Sheet className="mt-5 max-w-[310px] rotate-[1.5deg]" inner="px-4 py-5">
              <div className="flex items-center justify-between gap-3">
                <p className="font-mono text-[12px] leading-snug">
                  Proof of delivery
                  <br />
                  {ORDER.no}
                </p>
                <Stamp tone="mint" rotate={-7} className="text-[18px]">
                  Delivered
                </Stamp>
              </div>
            </Sheet>
          </div>
        </div>

        {/* The junction */}
        <div className="relative -mt-7 flex flex-col items-center text-center">
          <span className="z-10 inline-flex border-2 border-cta bg-[var(--hero-from)] px-3 py-2 font-mono text-[11.5px] font-bold uppercase tracking-[0.1em] text-white sm:text-[12.5px]">
            The aggregator splits it. Not us.
          </span>
          <h2 id="split-title" className="sr-only">
            At settlement the aggregator splits the money into your share and the commission
          </h2>
        </div>

        {/* The two lanes land */}
        <div className="relative grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-3 md:gap-10">
          <motion.div style={{ opacity: payO, y: payY }} className="rv md:ml-[8%]">
            <div className="relative rounded-[6px] bg-cta p-4 text-cta-foreground shadow-[0_0_80px_-10px_var(--cta)] md:p-7">
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.12em]">06 Settled, your share</p>
              <p className="mt-2 font-display text-[clamp(1.75rem,5.4vw,4.75rem)] font-extrabold leading-[0.92] tracking-[-0.03em]">In your bank.</p>
              <p className="mt-2 max-w-sm text-[13.5px] font-medium leading-snug md:text-[16px]">
                The total, less the commission and its GST. Paid to a/c ending 4821.
              </p>
              <motion.div className="absolute -right-2 -top-5 md:right-6 md:top-5" style={{ opacity: payStamp, scale: payS }}>
                <Stamp tone="violet" rotate={9} className="bg-cta text-[13px] md:text-[22px]">
                  Settled
                </Stamp>
              </motion.div>
            </div>
          </motion.div>
          <div className="pt-1 md:max-w-[340px] md:justify-self-end md:pr-[2%]">
            <Sheet inner="px-3.5 py-5 md:px-5">
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.1em]">Commission</p>
              <p className="mt-1 text-[13px] leading-snug md:text-[14px]">
                The rate is agreed with you at KYC. It is worked on the taxable value, never on the GST. Its GST is shown separately on every settlement.
              </p>
            </Sheet>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Rupee() {
  const reduce = useCalm();
  return (
    <div className="vendor-graph relative text-white">
      <Paid reduce={reduce} />
      <Hold reduce={reduce} />
      <Split reduce={reduce} />
      <div className="page-wrap pb-14 pt-4">
        <p className="max-w-2xl border-t border-dashed border-white/40 pt-4 font-mono text-[12.5px] leading-relaxed text-white/80">
          A sample order, to show how an order is built to move: every figure, name and account here is an illustration. Live payments begin when the school store opens.
        </p>
      </div>
    </div>
  );
}
