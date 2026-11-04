'use client';

/**
 * Every moving thing on the site, through Framer Motion (CLAUDE.md: one
 * vocabulary, one place to honour prefers-reduced-motion).
 *
 * `MotionProvider` wraps the whole site with `reducedMotion="user"`. Entrance
 * animations start from opacity 0 in the server HTML; every such element
 * carries the class 'rv', and the layout's <noscript> style forces 'rv'
 * visible, so a browser without JavaScript still reads the whole page.
 * Anything a world builds on `useScroll` must check `useCalm` itself
 * and show its finished state.
 */
import {
  MotionConfig,
  motion,
  useMotionTemplate,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
  type Variants,
} from 'framer-motion';
import { useRef, useSyncExternalStore, type ReactNode } from 'react';
import { cn } from '../lib/cn.ts';

export const EASE = [0.22, 1, 0.36, 1] as const;

const CALM_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeCalm(onChange: () => void): () => void {
  const media = window.matchMedia(CALM_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

/**
 * Whether the visitor asked for less motion. Use this, not Framer's own hook:
 * the server cannot know the setting, so that one makes the first browser render
 * disagree with the server's HTML. This one answers no for that first render, as
 * the server did, and then the truth.
 */
export function useCalm(): boolean {
  return useSyncExternalStore(subscribeCalm, () => window.matchMedia(CALM_QUERY).matches, () => false);
}

export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.6, ease: EASE }}>
      {children}
    </MotionConfig>
  );
}

const rise: Variants = {
  hidden: { opacity: 0, y: 28 },
  shown: { opacity: 1, y: 0 },
};

/** A block that rises into place the first time it scrolls into view. */
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      className={cn('rv', className)}
      variants={rise}
      initial="hidden"
      whileInView="shown"
      viewport={{ once: true, margin: '0px 0px -8% 0px' }}
      transition={{ delay }}
    >
      {children}
    </motion.div>
  );
}

/** Children arrive one after another; wrap each in `StaggerItem`. */
export function Stagger({ children, className, gap = 0.07 }: { children: ReactNode; className?: string; gap?: number }) {
  return (
    <motion.div
      className={className}
      variants={{ hidden: {}, shown: { transition: { staggerChildren: gap } } }}
      initial="hidden"
      whileInView="shown"
      viewport={{ once: true, margin: '0px 0px -6% 0px' }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div className={cn('rv', className)} variants={rise}>
      {children}
    </motion.div>
  );
}

/**
 * A headline whose words rise one by one from behind a mask. The accessible
 * name is the sentence, whatever the animation is doing. `immediate` plays on
 * load, for a hero.
 */
export function WordsUp({
  text,
  className,
  immediate = false,
  delay = 0,
}: {
  text: string;
  className?: string;
  immediate?: boolean;
  delay?: number;
}) {
  const words = text.split(' ');
  const when = immediate ? { animate: 'shown' as const } : { whileInView: 'shown' as const, viewport: { once: true } };
  return (
    <motion.span
      className={className}
      aria-label={text}
      role="text"
      initial="hidden"
      {...when}
      variants={{ hidden: {}, shown: { transition: { staggerChildren: 0.055, delayChildren: delay } } }}
    >
      {words.map((word, i) => (
        <span key={i} aria-hidden="true" className="inline-block overflow-hidden pb-[0.12em] -mb-[0.12em] align-bottom">
          <motion.span
            className="rv inline-block"
            variants={{ hidden: { y: '110%', opacity: 0 }, shown: { y: 0, opacity: 1 } }}
            transition={{ duration: 0.8, ease: EASE }}
          >
            {word}
            {i < words.length - 1 ? ' ' : ''}
          </motion.span>
        </span>
      ))}
    </motion.span>
  );
}

/** An endless horizontal strip. Reduced motion leaves it still and scrollable. */
export function Marquee({ children, className, seconds = 32, reverse = false }: { children: ReactNode; className?: string; seconds?: number; reverse?: boolean }) {
  const reduce = useCalm();
  if (reduce) return <div className={cn('flex overflow-x-auto', className)}>{children}</div>;
  return (
    <div className={cn('flex overflow-hidden', className)}>
      <motion.div
        className="flex w-max flex-none"
        animate={{ x: reverse ? ['-50%', '0%'] : ['0%', '-50%'] }}
        transition={{ duration: seconds, ease: 'linear', repeat: Infinity }}
      >
        <div className="flex flex-none">{children}</div>
        <div className="flex flex-none" aria-hidden="true">
          {children}
        </div>
      </motion.div>
    </div>
  );
}

/** A soft light that follows the pointer across a dark or light panel. */
export function Spotlight({ children, className, color = 'rgb(255 255 255 / 0.14)', size = 420 }: { children: ReactNode; className?: string; color?: string; size?: number }) {
  const x = useMotionValue(-999);
  const y = useMotionValue(-999);
  const background = useMotionTemplate`radial-gradient(${size}px circle at ${x}px ${y}px, ${color}, transparent 70%)`;
  return (
    <div
      className={cn('relative', className)}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        x.set(e.clientX - box.left);
        y.set(e.clientY - box.top);
      }}
    >
      <motion.div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10" style={{ background }} />
      {children}
    </div>
  );
}

/** A card that leans toward the pointer. */
export function Tilt({ children, className, degrees = 7 }: { children: ReactNode; className?: string; degrees?: number }) {
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const rotateX = useSpring(useTransform(py, [-0.5, 0.5], [degrees, -degrees]), { stiffness: 220, damping: 22 });
  const rotateY = useSpring(useTransform(px, [-0.5, 0.5], [-degrees, degrees]), { stiffness: 220, damping: 22 });
  return (
    <motion.div
      className={className}
      style={{ rotateX, rotateY, transformPerspective: 900 }}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        px.set((e.clientX - box.left) / box.width - 0.5);
        py.set((e.clientY - box.top) / box.height - 0.5);
      }}
      onPointerLeave={() => {
        px.set(0);
        py.set(0);
      }}
    >
      {children}
    </motion.div>
  );
}

/** Moves its children by `distance` px, up, across its pass through the viewport. */
export function Parallax({ children, className, distance = 80 }: { children: ReactNode; className?: string; distance?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const y = useTransform(scrollYProgress, [0, 1], [distance, -distance]);
  const reduce = useCalm();
  return (
    <div ref={ref} className={className}>
      <motion.div style={reduce ? {} : { y }}>{children}</motion.div>
    </div>
  );
}

function subscribeOnline(onChange: () => void): () => void {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}
