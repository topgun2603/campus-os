'use client';

import { motion, useAnimationFrame, useMotionTemplate, useMotionValue, useSpring, useTransform } from 'framer-motion';
import { useCalm } from './calm.ts';
import { ArrowRight } from 'lucide-react';
import { useRef } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button } from '../../ui/button.tsx';
import { EASE, WordsUp } from '../../ui/motion.tsx';

/**
 * The stage. A light follows the pointer and the roles chalked on the dark wall
 * come up under it. The light is a treat, never the only way to read them: on
 * touch, and with reduced motion, every word is simply there.
 */
const CHALK: { word: string; at: string; size: string; tilt: number }[] = [
  { word: 'PGT Physics', at: 'left-[6%] top-[15%]', size: 'text-[56px]', tilt: -3 },
  { word: 'Primary Teacher', at: 'left-[39%] top-[11%]', size: 'text-[44px]', tilt: 2 },
  { word: 'Librarian', at: 'right-[6%] top-[17%]', size: 'text-[60px]', tilt: -2 },
  { word: 'TGT Mathematics', at: 'left-[25%] top-[25%]', size: 'text-[38px]', tilt: 1.5 },
  { word: 'Lab Assistant', at: 'right-[20%] top-[32%]', size: 'text-[46px]', tilt: 3 },
  { word: 'Counsellor', at: 'right-[4%] top-[48%]', size: 'text-[62px]', tilt: -3 },
  { word: 'Special Educator', at: 'right-[8%] top-[66%]', size: 'text-[38px]', tilt: 2 },
  { word: 'Coach', at: 'right-[30%] top-[86%]', size: 'text-[44px]', tilt: -2 },
  { word: 'Front Office', at: 'right-[6%] top-[84%]', size: 'text-[34px]', tilt: 1 },
];

export function Stage({ portal }: { portal: string }) {
  const reduce = useCalm();
  const ref = useRef<HTMLElement>(null);
  const touched = useRef(false);
  const rigX = useMotionValue(720);
  const px = useMotionValue(980);
  const py = useMotionValue(420);
  const x = useSpring(px, { stiffness: 90, damping: 22, mass: 0.5 });
  const y = useSpring(py, { stiffness: 90, damping: 22, mass: 0.5 });

  // Until someone takes the light, it wanders, as a follow spot does between cues.
  useAnimationFrame((t) => {
    if (reduce || touched.current || !ref.current) return;
    const { offsetWidth: w, offsetHeight: h } = ref.current;
    rigX.set(w / 2);
    px.set(w * (0.62 + 0.28 * Math.sin(t / 3100)));
    py.set(h * (0.42 + 0.3 * Math.sin(t / 2300 + 1)));
  });

  const mask = useMotionTemplate`radial-gradient(340px circle at ${x}px ${y}px, black 34%, transparent 100%)`;
  const pool = useMotionTemplate`radial-gradient(420px circle at ${x}px ${y}px, color-mix(in oklab, var(--cta) 16%, transparent), transparent 72%)`;

  // The cone hangs from a rig above the middle of the stage.
  const angle = useTransform([x, y, rigX], ([a, b, r]) => Math.round((Math.atan2(Number(r) - Number(a), Number(b) + 40) * 18000) / Math.PI) / 100);
  const reach = useTransform([x, y, rigX], ([a, b, r]) => Math.round(Math.hypot(Number(a) - Number(r), Number(b) + 40) / 10 + 12) / 100);

  return (
    <section
      ref={ref}
      aria-labelledby="stage-title"
      className="careers-night relative isolate flex min-h-dvh flex-col overflow-hidden"
      onPointerMove={(e) => {
        if (e.pointerType === 'touch') return;
        touched.current = true;
        const box = e.currentTarget.getBoundingClientRect();
        px.set(e.clientX - box.left);
        py.set(e.clientY - box.top);
        rigX.set(box.width / 2);
      }}
    >
      {/* Rough edges for the chalk. */}
      <svg aria-hidden="true" className="absolute size-0">
        <filter id="careers-chalk">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="2.4" />
        </filter>
      </svg>

      {/* The light. Not on reduced motion: there is nothing to follow. */}
      {reduce ? null : (
        <>
          <motion.div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10" style={{ background: pool }} />
          <motion.div
            aria-hidden="true"
            className="careers-beam pointer-events-none absolute -top-10 left-1/2 -z-10 -ml-[140px] h-[1000px] w-[280px] origin-top md:-ml-[230px] md:w-[460px]"
            style={{ rotate: angle, scaleY: reach, opacity: 0.85 }}
          />
        </>
      )}

      {/* The wall, on a screen with a pointer. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-[5] hidden md:block">
        <ul className={cn('careers-chalk absolute inset-0', reduce ? 'text-white/70' : 'text-white/[0.13] [@media(hover:none)]:text-white/70')}>
          {CHALK.map((c) => (
            <li key={c.word} className={cn('absolute whitespace-nowrap leading-none', c.at, c.size)} style={{ rotate: `${c.tilt}deg` }}>
              {c.word}
            </li>
          ))}
        </ul>
        {reduce ? null : (
          <motion.ul className="careers-chalk absolute inset-0 text-white [@media(hover:none)]:hidden" style={{ maskImage: mask }}>
            {CHALK.map((c) => (
              <li key={c.word} className={cn('absolute whitespace-nowrap leading-none', c.at, c.size)} style={{ rotate: `${c.tilt}deg` }}>
                {c.word}
              </li>
            ))}
          </motion.ul>
        )}
      </div>

      <div className="page-wrap relative mt-auto pb-10 pt-24 md:pb-14">
        {/* The same roles, as words a phone and a screen reader can always read. */}
        <ul aria-label="Roles on the network" className="careers-chalk mb-7 flex flex-wrap gap-x-5 gap-y-1 text-[25px] leading-tight text-white/75 md:sr-only">
          {CHALK.slice(0, 6).map((c) => (
            <li key={c.word}>{c.word}</li>
          ))}
        </ul>
        <h1 id="stage-title" className="max-w-[11ch] font-serif text-[clamp(4rem,10.6vw,10.5rem)] font-normal leading-[0.92] tracking-[-0.025em] md:max-w-[14ch]">
          <WordsUp immediate text="Somewhere, a classroom is waiting" />{' '}
          <motion.span
            className="rv inline-block italic text-cta"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.75, duration: 1.4, ease: EASE }}
          >
            for you.
          </motion.span>
        </h1>
        <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Button asChild size="lg">
            <a href={portal}>
              See the openings <ArrowRight />
            </a>
          </Button>
          <p className="font-mono text-[12px] uppercase tracking-[0.14em] text-white/70">For teachers and school staff</p>
        </div>
      </div>
    </section>
  );
}
