'use client';

/**
 * Every moving thing on the site, through Framer Motion (CLAUDE.md: one
 * vocabulary, one place to honour prefers-reduced-motion).
 *
 * `MotionProvider` wraps the whole site with `reducedMotion="user"`, which
 * turns transforms off for a visitor who asked for less motion and keeps
 * opacity, so nothing jumps. Entrance animations start from opacity 0 in the
 * server HTML; every such element carries the class 'rv', and the layout's
 * <noscript> style forces 'rv' visible, so a browser without JavaScript still
 * sees every job. The markup itself is the final layout either way.
 */
import { AnimatePresence, MotionConfig, animate, motion, useAnimationControls, useInView, useReducedMotion, type Variants } from 'framer-motion';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

const EASE = [0.22, 1, 0.36, 1] as const;

const cx = (...names: (string | undefined)[]): string => names.filter(Boolean).join(' ');

export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.45, ease: EASE }}>
      {children}
    </MotionConfig>
  );
}

const rise: Variants = {
  hidden: { opacity: 0, y: 18 },
  shown: { opacity: 1, y: 0 },
};

/** A block that rises into place the first time it scrolls into view. */
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      className={cx('rv', className)}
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

const stagger: Variants = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.06 } },
};

/** A grid whose children arrive one after another. */
export function StaggerGrid({ children, className, as = 'ul' }: { children: ReactNode; className?: string; as?: 'ul' | 'div' }) {
  const Tag = as === 'ul' ? motion.ul : motion.div;
  return (
    <Tag className={className} variants={stagger} initial="hidden" whileInView="shown" viewport={{ once: true, margin: '0px 0px -5% 0px' }}>
      {children}
    </Tag>
  );
}

export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.li className={cx('rv', className)} variants={rise}>
      {children}
    </motion.li>
  );
}

/** A card link that lifts under the pointer and presses on tap. */
export function LiftLink({ href, children, className, label }: { href: string; children: ReactNode; className?: string; label?: string }) {
  return (
    <motion.a
      href={href}
      className={className}
      aria-label={label}
      whileHover={{ y: -6 }}
      whileTap={{ scale: 0.985 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
    >
      {children}
    </motion.a>
  );
}

/** A chip or button that responds to the pointer. */
export function PressLink({ href, children, className, current }: { href: string; children: ReactNode; className?: string; current?: boolean }) {
  return (
    <motion.a
      href={href}
      className={className}
      aria-current={current ? 'page' : undefined}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
    >
      {children}
    </motion.a>
  );
}

/**
 * The skeleton's breathing. Opacity only: a skeleton mirrors the final layout,
 * so it must not move, and reduced motion leaves opacity alone - which here is
 * the whole effect, slowed to something calm.
 */
export function Shimmer({ className, width }: { className?: string; width?: number | string }) {
  const reduce = useReducedMotion();
  return (
    <motion.span
      aria-hidden="true"
      className={className}
      style={width === undefined ? {} : { width }}
      initial={{ opacity: 0.55 }}
      animate={reduce ? { opacity: 0.7 } : { opacity: [0.55, 1, 0.55] }}
      transition={reduce ? { duration: 0 } : { duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
    />
  );
}

/** A busy button's spinner. Turns through Framer, so reduced motion stills it. */
export function Spinner({ className }: { className?: string }) {
  return (
    <motion.span
      aria-hidden="true"
      className={cx('inline-flex', className)}
      animate={{ rotate: 360 }}
      transition={{ duration: 0.85, repeat: Infinity, ease: 'linear' }}
    >
      <LoaderCircle />
    </motion.span>
  );
}

/**
 * One step of a multi-step form at a time: the leaving step fades left, the
 * next one arrives from the right. Keyed by the step's name.
 */
export function StepSwap({ step, children, className }: { step: string; children: ReactNode; className?: string }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={step}
        className={className}
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -24 }}
        transition={{ duration: 0.28, ease: EASE }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/** A message that appears and leaves in place (an error under a form, a "sent" note). */
export function Appear({ show, children, id }: { show: boolean; children: ReactNode; id?: string }) {
  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.div
          key={id ?? 'appear'}
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.22, ease: EASE }}
          className="overflow-hidden"
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/** A nudge sideways when a code is wrong. Bump `nonce` to replay it; the children stay mounted (and focused). */
export function Shake({ children, nonce, className }: { children: ReactNode; nonce: number; className?: string }) {
  const controls = useAnimationControls();
  useEffect(() => {
    if (nonce > 0) void controls.start({ x: [0, -8, 8, -5, 5, 0], transition: { duration: 0.4 } });
  }, [nonce, controls]);
  return (
    <motion.div className={className} animate={controls}>
      {children}
    </motion.div>
  );
}

/** Online state, true on the server (it rendered, so it was online). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** The offline state for a page that is already on screen: a quiet banner. */
export function OfflineBanner({ text }: { text: string }) {
  const online = useOnline();
  return (
    <motion.div
      role="status"
      aria-live="polite"
      className="sticky top-0 z-50 flex items-center justify-center gap-2.5 bg-highlight px-4 py-2.5 text-center text-sm font-semibold text-highlight-foreground [&[hidden]]:hidden"
      initial={false}
      animate={online ? { opacity: 0, y: -12, pointerEvents: 'none' } : { opacity: 1, y: 0, pointerEvents: 'auto' }}
      hidden={online}
    >
      <span className="size-2 flex-none rounded-full bg-current" aria-hidden="true" />
      {text}
    </motion.div>
  );
}

// ------------------------------------------------------- careers additions

/**
 * A number that counts up the first time it scrolls into view. Reduced
 * motion, or no JavaScript, shows the final value at once: the server HTML
 * already holds it, so nothing shifts.
 */
export function CountUp({ value, className, suffix = '' }: { value: number; className?: string; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, margin: '0px 0px -10% 0px' });
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(value);
  const started = useRef(false);
  useEffect(() => {
    if (!seen || reduce || started.current) return;
    started.current = true;
    setShown(0);
    const controls = animate(0, value, { duration: 1.6, ease: EASE, onUpdate: (v) => setShown(Math.round(v)) });
    return () => controls.stop();
  }, [seen, reduce, value]);
  return (
    <span ref={ref} className={className}>
      {shown.toLocaleString('en-IN')}
      {suffix}
    </span>
  );
}

/**
 * The hero's moving light: two soft blooms drifting slowly behind the
 * headline. Decorative, and still under reduced motion.
 */
export function Aurora({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const drift = (x: number[], y: number[], d: number) =>
    reduce ? {} : { animate: { x, y }, transition: { duration: d, repeat: Infinity, repeatType: 'mirror' as const, ease: 'easeInOut' as const } };
  return (
    <div aria-hidden="true" className={cx('pointer-events-none absolute inset-0 overflow-hidden', className)}>
      <motion.div
        className="absolute -left-[10%] top-[-20%] size-[46rem] rounded-full opacity-60 blur-3xl"
        style={{ background: 'radial-gradient(circle, color-mix(in srgb, var(--primary) 70%, transparent), transparent 65%)' }}
        {...drift([0, 120, -40], [0, 60, 20], 18)}
      />
      <motion.div
        className="absolute bottom-[-35%] right-[-10%] size-[42rem] rounded-full opacity-50 blur-3xl"
        style={{ background: 'radial-gradient(circle, color-mix(in srgb, var(--cta) 60%, transparent), transparent 65%)' }}
        {...drift([0, -140, 40], [0, -50, 10], 22)}
      />
    </div>
  );
}

/** Words that rise into place one after another: the hero headline's entrance. */
export function RiseWords({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.span
      className={cx('rv inline-block', className)}
      initial={{ opacity: 0, y: '0.35em' }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.8, delay, ease: EASE }}
    >
      {children}
    </motion.span>
  );
}

/** A plain fade and rise on mount, for things above the fold. */
export function FadeIn({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div className={cx('rv', className)} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay, ease: EASE }}>
      {children}
    </motion.div>
  );
}

/** A profile's completeness, as a ring that fills once. */
export function ProgressRing({ value, size = 88, stroke = 8, label }: { value: number; size?: number; stroke?: number; label: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.12} strokeWidth={stroke} />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--cta)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        initial={{ strokeDashoffset: c }}
        animate={{ strokeDashoffset: c * (1 - value / 100) }}
        transition={{ duration: 1.2, ease: EASE, delay: 0.2 }}
      />
    </svg>
  );
}

/**
 * The confirmation moment: a check that draws itself inside a ring of sparks
 * flying out. Reduced motion keeps the check and drops the sparks' travel.
 */
export function SuccessBurst() {
  const reduce = useReducedMotion();
  const sparks = Array.from({ length: 14 }, (_, i) => {
    const angle = (i / 14) * Math.PI * 2;
    const dist = 84 + (i % 3) * 18;
    return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist, colour: i % 3 === 0 ? 'var(--cta)' : i % 3 === 1 ? 'var(--primary)' : 'var(--highlight)', size: 6 + (i % 4) * 2 };
  });
  return (
    <div className="relative mx-auto grid size-40 place-items-center" aria-hidden="true">
      {reduce
        ? null
        : sparks.map((s, i) => (
            <motion.span
              key={i}
              className="absolute rounded-full"
              style={{ width: s.size, height: s.size, background: s.colour }}
              initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
              animate={{ x: s.x, y: s.y, opacity: [0, 1, 0], scale: [0.4, 1, 0.6] }}
              transition={{ duration: 1.1, delay: 0.25 + (i % 5) * 0.02, ease: EASE }}
            />
          ))}
      <motion.div
        className="grid size-28 place-items-center rounded-full bg-cta shadow-glow"
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 18 }}
      >
        <svg viewBox="0 0 48 48" className="size-14 text-cta-foreground" fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
          <motion.path d="M12 25 L21 34 L37 15" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.5, delay: 0.3, ease: EASE }} />
        </svg>
      </motion.div>
    </div>
  );
}

/** A thin bar across the top while a filter change loads the next results. */
export function TopProgress({ busy }: { busy: boolean }) {
  return (
    <AnimatePresence>
      {busy ? (
        <motion.div
          key="bar"
          className="fixed inset-x-0 top-0 z-[70] h-[3px] origin-left bg-cta"
          initial={{ scaleX: 0, opacity: 1 }}
          animate={{ scaleX: 0.85 }}
          exit={{ scaleX: 1, opacity: 0 }}
          transition={{ duration: 1.2, ease: EASE }}
        />
      ) : null}
    </AnimatePresence>
  );
}

/**
 * One card in a list that grows into place when added and folds away when
 * removed (a job, a degree). It must sit directly inside <AnimatePresence>.
 */
export function ListEntry({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <motion.li
      id={id}
      initial={{ opacity: 0, height: 0, y: 8 }}
      animate={{ opacity: 1, height: 'auto', y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.28, ease: EASE }}
      className={className}
    >
      {children}
    </motion.li>
  );
}

/** Re-exported so a screen that animates a list does not reach past this file for Framer. */
export { AnimatePresence };
