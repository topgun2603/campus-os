'use client';

import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { BusTop } from './art.tsx';

/**
 * Reduced motion, read after the page has hydrated, so the server's HTML and the
 * browser's first paint agree whatever the reader's setting.
 */
export function useCalm(): boolean {
  const reduce = useReducedMotion();
  const [calm, setCalm] = useState(false);
  useEffect(() => setCalm(!!reduce), [reduce]);
  return calm;
}

/**
 * The stone at the side of an Indian road: white, rounded at the top, its cap
 * painted. Here it marks each stretch of the page rather than a distance.
 */
export function Milestone({ cap, label }: { cap: string; label: string }) {
  return (
    <p className="inline-flex w-[76px] flex-col overflow-hidden rounded-t-[30px] rounded-b-[6px] bg-white text-center shadow-[0_8px_18px_-8px_rgb(0_0_0/0.5)] ring-1 ring-black/10">
      <span className="sign-small bg-[var(--n2)] pb-1 pt-2.5 text-[20px] text-white">{cap}</span>
      <span className="px-1 py-1.5 font-display text-[13px] font-bold text-[var(--n0)]">{label}</span>
    </p>
  );
}

/**
 * The road goes on down the page, across it rather than beside it: a strip of the
 * same road between sections, the orange line drawing and the bus crossing as the
 * reader passes. It costs the sections no width.
 */
export function RoadBand() {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useCalm();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const x = useTransform(scrollYProgress, [0.1, 0.9], ['-4vw', '100vw']);
  return (
    <div ref={ref} aria-hidden="true" className="relative h-11 overflow-hidden" style={{ background: 'var(--road)', boxShadow: 'inset 0 2px 0 var(--asphalt), inset 0 -2px 0 var(--asphalt)' }}>
      <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2" style={{ backgroundImage: 'repeating-linear-gradient(to right, var(--cream) 0 16px, transparent 16px 42px)' }} />
      <motion.div className="absolute inset-y-[15px] left-0 w-full origin-left bg-cta" style={reduce ? { scaleX: 0 } : { scaleX: scrollYProgress }} />
      <motion.div className="absolute left-0 top-[6px]" style={reduce ? { x: '60vw' } : { x }}>
        <svg viewBox="-38 -18 76 36" className="h-8 w-[68px]">
          <BusTop />
        </svg>
      </motion.div>
    </div>
  );
}
