'use client';

import { motion, useReducedMotion } from 'framer-motion';

/**
 * The cities and boards on the network, drifting along the foot of the hero.
 * Decorative (the same cities are in the search's list); reduced motion
 * stops it where it stands.
 */
export function Marquee({ items }: { items: string[] }) {
  const reduce = useReducedMotion();
  const row = [...items, ...items];
  return (
    <div aria-hidden="true" className="relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]">
      <motion.div
        className="flex w-max gap-10 whitespace-nowrap py-1"
        animate={reduce ? {} : { x: ['0%', '-50%'] }}
        transition={{ duration: Math.max(30, items.length * 4), repeat: Infinity, ease: 'linear' }}
      >
        {row.map((item, i) => (
          <span key={i} className="display flex items-center gap-10 text-[22px] italic text-white/35 sm:text-[26px]">
            {item}
            <span className="size-1.5 rounded-full bg-cta/70 not-italic" />
          </span>
        ))}
      </motion.div>
    </div>
  );
}
