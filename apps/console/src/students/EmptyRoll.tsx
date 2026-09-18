import { motion, useReducedMotion } from 'framer-motion';

/**
 * The drawing on an empty roster.
 *
 * Three empty rows and a face arriving into the first, which is literally what
 * the two buttons under it do. An empty register with a pen resting on it says
 * "not started"; a grey box says "broken", and a school signing in on their
 * first morning cannot tell those apart from the words alone.
 *
 * Inline SVG from tokens rather than an asset: it follows the school's accent
 * and the dark theme without a second file to re-export, and costs no request.
 *
 * Motion is Framer, like everything else that moves here, so there is one place
 * that honours prefers-reduced-motion - and it is honoured. The animation is
 * decorative; for somebody who has asked for less of it, the drawing simply
 * arrives finished rather than playing a shorter version of the same thing.
 */
export function EmptyRoll() {
  const still = useReducedMotion();

  /** Rows of the register, drawn in as though being ruled. */
  const line = (i: number) => ({
    initial: still ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.35 },
    animate: { pathLength: 1, opacity: 1 },
    transition: { duration: 0.5, delay: 0.15 + i * 0.12, ease: [0.22, 1, 0.36, 1] as const },
  });

  return (
    <svg
      viewBox="0 0 200 128"
      className="mb-1 h-32 w-[200px]"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* The register. */}
      <rect
        x="26"
        y="18"
        width="148"
        height="94"
        rx="10"
        className="fill-card stroke-border"
        strokeWidth="2"
      />
      {/* Its spine, so it reads as a book rather than a card. */}
      <path d="M50 18v94" className="stroke-border" strokeWidth="2" />

      {[0, 1, 2].map((i) => (
        <g key={i}>
          <motion.circle
            cx="68"
            cy={44 + i * 26}
            r="7"
            className="fill-[var(--ais-state-loading-bg)]"
            {...line(i)}
          />
          <motion.path
            d={`M84 ${44 + i * 26}h70`}
            className="stroke-[var(--ais-state-loading-bg)]"
            strokeWidth="6"
            strokeLinecap="round"
            {...line(i)}
          />
        </g>
      ))}

      {/*
        The first child arriving. Lands on the top row rather than floating
        beside it, because the point of the drawing is that the empty row is
        where they go.
      */}
      <motion.g
        initial={still ? { y: 0, opacity: 1 } : { y: -18, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.45, delay: still ? 0 : 0.6, ease: [0.22, 1, 0.36, 1] }}
      >
        <circle cx="68" cy="44" r="9" className="fill-accent" />
        <circle cx="68" cy="41" r="3.2" className="fill-[var(--ais-color-accent-indigo)]" />
        <path
          d="M62.5 49.5a6 6 0 0 1 11 0"
          className="stroke-[var(--ais-color-accent-indigo)]"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </motion.g>
    </svg>
  );
}
