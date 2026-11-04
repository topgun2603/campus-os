'use client';

import { motion, useReducedMotion, type PanInfo } from 'framer-motion';
import { ArrowRight, ChevronDown, ChevronUp, Flag, Heart } from 'lucide-react';
import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button } from '../../ui/button.tsx';
import { Marquee, Reveal } from '../../ui/motion.tsx';
import { Phone } from '../../ui/devices.tsx';

/** A short on Learn is a clip of a teacher. These are drawn stand-ins, so the page stays light. */
const SHORTS: readonly { title: string; teacher: string; subject: string; bg: string; Scene: (p: { on: boolean }) => ReactNode }[] = [
  { title: 'Why ½ + ⅓ is not ⅖', teacher: 'Meena Krishnan', subject: 'Class 5 Maths', bg: 'linear-gradient(170deg, var(--cover0-from), var(--cover0-to))', Scene: FractionScene },
  { title: 'Where a leaf gets its lunch', teacher: 'Rakesh Yadav', subject: 'Class 7 Science', bg: 'linear-gradient(170deg, var(--cover3-from), var(--cover3-to))', Scene: LeafScene },
  { title: 'ல, ள, ழ: three sounds, not one', teacher: 'Thenmozhi R.', subject: 'Tamil grammar', bg: 'linear-gradient(170deg, var(--cover4-from), var(--cover4-to))', Scene: LetterScene },
  { title: 'Comfortable has three beats', teacher: 'Joseph Mathew', subject: 'Spoken English', bg: 'linear-gradient(170deg, var(--cover2-from), var(--cover2-to))', Scene: BeatScene },
];

const ASKS = ['Why is the sky blue?', 'What is a mole, really?', 'Why does ice float?', 'Is zero even?', 'Who wrote the Preamble?', 'What does a verb do?', 'Why do ships float?'];

export function Reel({ learn }: { learn: string }) {
  const [at, setAt] = useState(0);
  const go = (d: number) => setAt((a) => (a + d + SHORTS.length) % SHORTS.length);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      go(1);
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      go(-1);
    }
  };
  // A finger going up or down still scrolls the page, so the phone never traps
  // anyone: a mouse drags up and down, and a finger swipes across.
  const onPanEnd = (_: unknown, { offset }: PanInfo) => {
    const across = Math.abs(offset.x) > Math.abs(offset.y);
    const d = across ? offset.x : offset.y;
    if (d < -40) go(1);
    else if (d > 40) go(-1);
  };

  return (
    <section className="grain relative overflow-hidden bg-deep py-16 text-white lg:py-24">
      {/* Questions drifting behind everything, too big to read all at once. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-[38%] font-serif text-[clamp(5rem,13vw,13rem)] italic leading-none text-white/[0.09]">
        <Marquee seconds={80}>
          {ASKS.map((a) => (
            <span key={a} className="whitespace-nowrap pr-[0.5em]">
              {a}
            </span>
          ))}
        </Marquee>
      </div>

      <div className="page-wrap relative grid items-center gap-x-10 gap-y-10 lg:grid-cols-[1.25fr_auto_1fr]">
        <Reveal>
          <h2 className="learn-big text-[clamp(3.4rem,8.5vw,7.4rem)]">
            Two minutes. <span className="block font-serif font-normal italic tracking-[-0.02em] text-cta">One idea.</span>
          </h2>
          <p className="mt-5 max-w-[26em] text-[17px] leading-snug text-white/90 lg:text-[20px]">
            Shorts are the one reel you can feel fine about. Teachers make them, a person checks every one before it goes up, and a short can lead straight to the full course.
          </p>
          <Button asChild size="lg" className="mt-7">
            <a href={`${learn}/shorts`}>
              Watch Shorts <ArrowRight />
            </a>
          </Button>
        </Reveal>

        <div className="relative mx-auto flex items-center gap-3 lg:gap-4">
          <Phone className="w-[272px] sm:w-[300px]">
            <div
              role="group"
              aria-roledescription="carousel"
              aria-label="Sample Shorts. Swipe, drag, or use the arrow keys."
              tabIndex={0}
              onKeyDown={onKey}
              className="absolute inset-0 overflow-hidden focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-cta"
            >
              <motion.div
                className="absolute inset-0 cursor-grab touch-pan-y select-none active:cursor-grabbing"
                animate={{ y: `${-at * 100}%` }}
                transition={{ type: 'spring', stiffness: 220, damping: 28 }}
                onPanEnd={onPanEnd}
              >
                {SHORTS.map((s, i) => (
                  <div key={s.title} className="absolute inset-x-0 h-full" style={{ top: `${i * 100}%`, background: s.bg }} aria-hidden={i !== at}>
                    <div className="absolute inset-0 pb-[28%] pt-[16%]">
                      <s.Scene on={i === at} />
                    </div>
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/40 to-transparent px-4 pb-5 pt-16 text-white">
                      <p className="pr-12 text-[12px] font-semibold">{s.teacher}</p>
                      <p className="mt-0.5 pr-12 font-display text-[20px] font-bold leading-[1.1] tracking-[-0.02em]">{s.title}</p>
                      <span className="mt-2.5 inline-flex h-8 items-center rounded-full bg-cta px-3 text-[12px] font-bold text-cta-foreground">View course</span>
                    </div>
                    <div aria-hidden="true" className="absolute bottom-[22%] right-3 grid justify-items-center gap-3 text-white">
                      <Heart className="size-6" />
                      <Flag className="size-5" />
                    </div>
                  </div>
                ))}
              </motion.div>
              <p className="pointer-events-none absolute inset-x-0 top-7 z-10 text-center font-display text-[15px] font-bold text-white">Shorts</p>
            </div>
          </Phone>
          <div className="grid gap-2">
            <button type="button" aria-label="Previous short" onClick={() => go(-1)} className="grid size-11 place-items-center rounded-full bg-white/12 transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-cta">
              <ChevronUp className="size-5" />
            </button>
            <button type="button" aria-label="Next short" onClick={() => go(1)} className="grid size-11 place-items-center rounded-full bg-cta text-cta-foreground transition-colors hover:brightness-105 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-white">
              <ChevronDown className="size-5" />
            </button>
          </div>
        </div>

        <ol className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-1">
          {SHORTS.map((s, i) => (
            <li key={s.title}>
              <button
                type="button"
                aria-current={i === at ? 'true' : undefined}
                onClick={() => setAt(i)}
                className={cn(
                  'flex min-h-[64px] w-full items-center gap-3 rounded-[18px] px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-cta',
                  i === at ? 'bg-cta text-cta-foreground' : 'bg-white/[0.07] text-white hover:bg-white/15',
                )}
              >
                <span className="font-mono text-[12px] font-medium">{String(i + 1).padStart(2, '0')}</span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold leading-tight">{s.title}</span>
                  <span className={cn('mt-0.5 block text-[13px]', i === at ? 'text-cta-foreground/85' : 'text-white/80')}>{s.subject}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function useLoop(on: boolean, steps: number, ms = 1500): number {
  const reduce = useReducedMotion();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on || reduce) {
      setN(steps - 1);
      return;
    }
    setN(0);
    const t = setInterval(() => setN((v) => (v + 1) % steps), ms);
    return () => clearInterval(t);
  }, [on, reduce, steps, ms]);
  return n;
}

function FractionScene({ on }: { on: boolean }) {
  const n = useLoop(on, 3);
  const cells = 6;
  const filled = n === 0 ? 0 : n === 1 ? 3 : 5;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 px-5 text-white">
      <p className="font-display text-[44px] font-extrabold leading-none tracking-[-0.03em]">
        {n === 0 ? '½ + ⅓' : n === 1 ? '3⁄6 + 2⁄6' : '= 5⁄6'}
      </p>
      <div className="grid w-full grid-cols-6 gap-1.5">
        {Array.from({ length: cells }, (_, i) => (
          <motion.div
            key={i}
            className="h-20 rounded-[8px] border-2 border-white"
            animate={{ backgroundColor: i < filled ? (i < 3 ? 'rgb(255 193 7)' : 'rgb(255 255 255)') : 'rgba(255,255,255,0)' }}
            transition={{ duration: 0.4 }}
          />
        ))}
      </div>
      <p className="text-center text-[14px] font-medium">{n === 0 ? 'The pieces are not the same size.' : n === 1 ? 'Cut both into sixths.' : 'Now they add.'}</p>
    </div>
  );
}

function LeafScene({ on }: { on: boolean }) {
  const reduce = useReducedMotion();
  const live = on && !reduce;
  return (
    <svg viewBox="0 0 280 300" className="size-full" role="presentation">
      <motion.circle cx={226} cy={46} r={32} fill="var(--cta)" animate={live ? { scale: [1, 1.12, 1] } : undefined} transition={{ duration: 2.4, repeat: Infinity }} />
      {[0, 1, 2].map((i) => (
        <motion.path
          key={i}
          d={`M${206 - i * 18} ${70 + i * 6}L${150 - i * 22} ${146 + i * 6}`}
          stroke="var(--cta)"
          strokeWidth={5}
          strokeLinecap="round"
          strokeDasharray="8 10"
          animate={live ? { strokeDashoffset: [0, -36] } : undefined}
          transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
        />
      ))}
      <path d="M40 262C20 170 90 100 176 124 200 200 130 280 40 262Z" fill="var(--hero-from)" stroke="white" strokeWidth={3} />
      <path d="M40 262C80 214 124 170 176 124M78 220 70 172M108 190 100 142M78 220 134 226M108 190 160 190" fill="none" stroke="white" strokeWidth={2.5} strokeLinecap="round" />
      {[0, 1, 2].map((i) => (
        <motion.circle
          key={i}
          cx={96 + i * 34}
          cy={196 - i * 14}
          r={5}
          fill="white"
          animate={live ? { cy: [196 - i * 14, 96 - i * 14], opacity: [1, 0] } : undefined}
          transition={{ duration: 2.2, repeat: Infinity, delay: i * 0.6 }}
        />
      ))}
    </svg>
  );
}

function LetterScene({ on }: { on: boolean }) {
  const n = useLoop(on, 3);
  const letters = ['ல', 'ள', 'ழ'];
  const hints = ['Tongue behind the teeth', 'Tongue curled back', 'Tongue curled, and no touch'];
  return (
    <div className="flex h-full flex-col items-center justify-center text-white">
      <div lang="ta" className="flex gap-3 font-display font-bold leading-none">
        {letters.map((l, i) => (
          <motion.span key={l} animate={{ scale: i === n ? 1.5 : 0.8, opacity: i === n ? 1 : 0.7 }} className="px-2 text-[62px]">
            {l}
          </motion.span>
        ))}
      </div>
      <p className="mt-8 px-4 text-center text-[15px] font-semibold">{hints[n]}</p>
    </div>
  );
}

function BeatScene({ on }: { on: boolean }) {
  const n = useLoop(on, 3, 900);
  const beats = ['COM', 'fta', 'ble'];
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 text-white">
      <div className="flex items-end gap-2 font-display font-extrabold tracking-[-0.03em]">
        {beats.map((b, i) => (
          <motion.span key={b} animate={{ y: i === n ? -14 : 0, color: i === n ? 'rgb(255 193 7)' : 'rgb(255 255 255)' }} className="text-[44px] leading-none">
            {b}
          </motion.span>
        ))}
      </div>
      <p className="text-[15px] font-semibold">Not com-for-ta-ble.</p>
    </div>
  );
}
