'use client';

/**
 * The home hero's stage: a spotlight sweeping over the headline, three blooms
 * of colour, a grid floor running toward the reader, chalk marks drifting like
 * a blackboard's, and the headline's own moving parts - the word that turns
 * over (classroom, science lab, staff room, library) and the chalk stroke
 * under "is waiting.". All decorative and hidden from assistive technology;
 * under reduced motion every part stands still.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useState, type ReactNode } from 'react';

const EASE = [0.22, 1, 0.36, 1] as const;

/** The light, the floor and the chalk, behind everything in the hero. */
export function HeroStage() {
  const reduce = useReducedMotion();
  const drift = (x: number[], y: number[], d: number) =>
    reduce ? {} : { animate: { x, y }, transition: { duration: d, repeat: Infinity, repeatType: 'mirror' as const, ease: 'easeInOut' as const } };
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Three blooms: violet high left, coral low right, a hot pink between them. */}
      <motion.div
        className="absolute -left-[12%] top-[-25%] size-[50rem] rounded-full opacity-80 blur-3xl"
        style={{ background: 'radial-gradient(circle, color-mix(in srgb, var(--primary) 85%, transparent), transparent 62%)' }}
        {...drift([0, 140, -40], [0, 70, 20], 18)}
      />
      <motion.div
        className="absolute bottom-[-40%] right-[-12%] size-[46rem] rounded-full opacity-70 blur-3xl"
        style={{ background: 'radial-gradient(circle, color-mix(in srgb, var(--cta) 80%, transparent), transparent 62%)' }}
        {...drift([0, -160, 40], [0, -60, 10], 22)}
      />
      <motion.div
        className="absolute left-[38%] top-[20%] size-[30rem] rounded-full opacity-45 blur-3xl"
        style={{ background: 'radial-gradient(circle, color-mix(in srgb, var(--pink) 75%, transparent), transparent 62%)' }}
        {...drift([0, 80, -100], [0, -40, 50], 26)}
      />

      {/* The spotlight: a soft beam from above, swaying over the headline. */}
      <div className="hero-beam absolute left-[32%] top-[-20%] h-[140%] w-[70rem] -translate-x-1/2 motion-safe:animate-[beam-sway_14s_ease-in-out_infinite]" />

      {/* The stage floor, running toward the reader. */}
      <div className="absolute inset-x-[-25%] bottom-0 h-[55%] [perspective:600px]">
        <div className="hero-floor absolute inset-0 origin-bottom [transform:rotateX(62deg)] motion-safe:animate-[floor-run_3s_linear_infinite]" />
      </div>

      {/* Chalk on the blackboard. */}
      {CHALK.map((c) => (
        <motion.span
          key={c.mark}
          className={`display absolute select-none font-medium italic text-white/[0.13] ${c.className}`}
          style={{ rotate: c.tilt }}
          {...(reduce ? {} : { animate: { y: [0, -18, 0], opacity: [0.7, 1, 0.7] }, transition: { duration: c.d, repeat: Infinity, ease: 'easeInOut', delay: c.delay } })}
        >
          {c.mark}
        </motion.span>
      ))}

      {/* Grain, so the gradients read as light rather than as a fill. */}
      <div className="hero-grain absolute inset-0 opacity-[0.09] mix-blend-overlay" />
    </div>
  );
}

const CHALK = [
  { mark: 'A+', className: 'left-[4%] top-[18%] text-[64px] max-lg:hidden', tilt: -12, d: 7, delay: 0 },
  { mark: 'π', className: 'right-[6%] top-[9%] text-[72px]', tilt: 10, d: 8, delay: 1.2 },
  { mark: '√x', className: 'left-[46%] top-[6%] text-[44px] max-sm:hidden', tilt: -6, d: 9, delay: 0.6 },
  { mark: '✓', className: 'right-[42%] bottom-[30%] text-[56px] max-lg:hidden', tilt: 8, d: 6.5, delay: 2 },
  { mark: 'abc', className: 'left-[2%] bottom-[34%] text-[40px] max-lg:hidden', tilt: 6, d: 8.5, delay: 1.6 },
  { mark: 'Σ', className: 'right-[3%] bottom-[38%] text-[52px] max-sm:hidden', tilt: -10, d: 7.5, delay: 0.3 },
] as const;

/**
 * The word that turns over in the headline. Every word sits in the same grid
 * cell, so the slot is as wide as the longest and the line never jumps; the
 * one in turn rises in, the one before rises out, and the cell clips both.
 */
export function TurningWord({ words, className }: { words: readonly string[]; className?: string }) {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduce || words.length < 2) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % words.length), 2600);
    return () => window.clearInterval(t);
  }, [reduce, words.length]);
  return (
    <span className={`relative inline-grid overflow-hidden pb-[0.14em] -mb-[0.14em] align-bottom ${className ?? ''}`}>
      {words.map((w, n) => {
        const place = n === i ? 'in' : n === (i - 1 + words.length) % words.length ? 'out' : 'next';
        return (
          <span
            key={w}
            data-place={place}
            aria-hidden={place !== 'in'}
            className={`text-spark col-start-1 row-start-1 whitespace-nowrap motion-safe:animate-[spark-shift_5s_linear_infinite] ${
              place === 'in'
                ? 'translate-y-0 opacity-100 transition-[translate,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]'
                : place === 'out'
                  ? '-translate-y-[90%] opacity-0 transition-[translate,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]'
                  : 'translate-y-[90%] opacity-0'
            }`}
          >
            {w}
          </span>
        );
      })}
    </span>
  );
}

/** A chalk stroke drawn under its words once they have risen. */
export function ChalkUnderline({ children, delay = 0.9 }: { children: ReactNode; delay?: number }) {
  const reduce = useReducedMotion();
  return (
    <span className="relative inline-block">
      {children}
      <svg aria-hidden="true" viewBox="0 0 300 24" preserveAspectRatio="none" className="absolute -bottom-[0.12em] left-0 h-[0.22em] w-full overflow-visible">
        <motion.path
          d="M4 16 C 60 6, 120 4, 170 10 S 260 20, 296 8"
          fill="none"
          stroke="var(--cta)"
          strokeWidth="6"
          strokeLinecap="round"
          initial={reduce ? false : { pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 1.1, delay, ease: EASE }}
        />
      </svg>
    </span>
  );
}

/** A frame whose border light turns slowly: for the live stream of openings. */
export function GlowFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={`relative isolate rounded-[32px] p-[1.5px] ${className ?? ''}`}>
      <div aria-hidden="true" className="absolute inset-0 -z-10 overflow-hidden rounded-[32px]">
        <div className="hero-ring absolute left-1/2 top-1/2 aspect-square w-[160%] -translate-x-1/2 -translate-y-1/2 motion-safe:animate-[ring-spin_9s_linear_infinite]" />
      </div>
      <div aria-hidden="true" className="absolute -inset-6 -z-20 rounded-[48px] bg-cta/20 blur-3xl" />
      <div className="rounded-[30.5px] bg-[var(--hero-from)]/85">{children}</div>
    </div>
  );
}
