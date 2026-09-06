import { motion } from 'framer-motion';
import { useStrings } from '../i18n/context.js';

/**
 * "Skeletons mirror the final layout, so nothing shifts when data lands."
 *
 * That is why the skeletons live beside the components they stand in for
 * rather than being drawn per screen: a grey box of the wrong height is worse
 * than a spinner, because the page settles under the reader's eye just as they
 * start to read it. `SkeletonRow` and `SkeletonKpi` are built from the same
 * class names and the same boxes as `DataRow` and `KpiCard`, so the two agree
 * by construction and keep agreeing when one of them changes.
 *
 * The pulse is Framer Motion like everything else that moves here, so the
 * single `MotionConfig reducedMotion="user"` in main.tsx stills it for anybody
 * who has asked for less movement - a shimmering page is a genuinely hostile
 * thing for some people, and a stationary grey block still says "loading".
 */
export function Skeleton({ width = '100%', height = 12 }: { width?: string | number; height?: number }) {
  return (
    <motion.span
      className="skeleton"
      aria-hidden="true"
      style={{ width, height }}
      animate={{ opacity: [0.55, 1, 0.55] }}
      transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
    />
  );
}

/** The loading state of a list. Same grid, same 44px floor, same mark box. */
export function SkeletonRow() {
  return (
    <div className="row row--skeleton" aria-hidden="true">
      <span className="row-mark">
        <Skeleton width={16} height={10} />
      </span>
      <span className="row-text">
        <Skeleton width="42%" height={13} />
        <Skeleton width="26%" height={11} />
      </span>
    </div>
  );
}

/** The loading state of a KPI. Label, metric, note - in their final places. */
export function SkeletonKpi() {
  return (
    <div className="kpi kpi--skeleton" aria-hidden="true">
      <Skeleton width="45%" height={10} />
      <Skeleton width="35%" height={26} />
      <Skeleton width="60%" height={11} />
    </div>
  );
}

/**
 * The one thing a screen must say out loud.
 *
 * The boxes above are hidden from a screen reader - a reader that announced
 * six grey rectangles would be describing the wait rather than reporting it.
 * This says it once, politely, and the screen puts it beside its skeletons.
 */
export function LoadingLabel({ children }: { children?: string }) {
  const t = useStrings();
  return (
    <span className="skeleton-label ais-type-meta" role="status" aria-live="polite">
      {children ?? t.states.loading}
    </span>
  );
}
