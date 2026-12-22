import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useRouterState } from '@tanstack/react-router';
import { BRAND_NAME, BRAND_TAGLINE, CampusMark } from '../auth/CampusMark.js';
import { inFlightNow, onActivity } from './activity.js';

/**
 * The console's own loader (owner, 2026-11-01).
 *
 * Two pieces, one look. The full-screen one stands while the console signs
 * somebody back in or opens their console after signing in: the Realtime Schools
 * mark in a turning ring of the brand's blues, on the sign-in page's navy,
 * so the step from sign-in to console never flashes white. The bar runs
 * along the top of the console whenever a request or a change of screen is
 * under way.
 */
export function AppLoader({ label }: { label: string }) {
  return (
    <div
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-6 overflow-hidden bg-[#071637]"
      role="status"
      aria-live="polite"
      data-part="app-loader"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_40%,rgba(37,99,235,0.45),transparent_70%)]"
      />
      <span className="relative flex size-32 items-center justify-center" aria-hidden="true">
        <motion.span
          className="absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,#38BDF8_90deg,#0A66FF_200deg,#A855F7_300deg,transparent_360deg)] [mask:radial-gradient(farthest-side,transparent_calc(100%-5px),#000_calc(100%-4px))]"
          animate={{ rotate: 360 }}
          transition={{ duration: 1.1, ease: 'linear', repeat: Infinity }}
        />
        <motion.span
          className="flex size-24 items-center justify-center rounded-full bg-white"
          animate={{ scale: [1, 1.05, 1] }}
          transition={{ duration: 1.6, ease: 'easeInOut', repeat: Infinity }}
        >
          <CampusMark className="w-16" />
        </motion.span>
      </span>
      <span className="relative flex flex-col items-center gap-2">
        <span className="text-[26px] font-extrabold tracking-tight text-white">
          {BRAND_NAME}
        </span>
        <span className="text-[11px] font-bold uppercase tracking-[0.3em] text-[#38BDF8]">{BRAND_TAGLINE}</span>
        <span className="text-body text-white/70">{label}</span>
      </span>
      <span className="relative h-1 w-48 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        <motion.span
          className="absolute inset-y-0 w-1/2 rounded-full bg-gradient-to-r from-[#38BDF8] via-[#0A66FF] to-[#A855F7]"
          initial={{ x: '-100%' }}
          animate={{ x: '200%' }}
          transition={{ duration: 1.2, ease: 'easeInOut', repeat: Infinity }}
        />
      </span>
    </div>
  );
}

/** Requests in flight, as a number a component can render from. */
function useInFlight(): number {
  const [count, setCount] = useState(inFlightNow);
  useEffect(() => onActivity(setCount), []);
  return count;
}

/**
 * The bar along the top of the console.
 *
 * Held back for a moment before it shows, so a request that answers at
 * once does not flicker a bar on and off; once shown it runs until the last
 * request and the screen change have both finished.
 */
export function TopLoader() {
  const requests = useInFlight();
  const changing = useRouterState({ select: (state) => state.status === 'pending' });
  const busy = requests > 0 || changing;
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!busy) {
      setShown(false);
      return;
    }
    const timer = window.setTimeout(() => setShown(true), 150);
    return () => window.clearTimeout(timer);
  }, [busy]);

  return (
    <AnimatePresence>
      {shown ? (
        <motion.div
          key="top-loader"
          className="pointer-events-none fixed inset-x-0 top-0 z-[150] h-[3px] overflow-hidden bg-[#0A66FF]/15"
          role="progressbar"
          aria-label="Loading"
          data-part="top-loader"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <motion.span
            className="absolute inset-y-0 w-2/5 rounded-full bg-gradient-to-r from-[#38BDF8] via-[#0A66FF] to-[#A855F7] shadow-[0_0_10px_#0A66FF]"
            initial={{ x: '-100%' }}
            animate={{ x: '260%' }}
            transition={{ duration: 1.1, ease: 'easeInOut', repeat: Infinity }}
          />
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
