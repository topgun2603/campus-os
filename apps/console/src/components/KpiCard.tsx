import { motion } from 'framer-motion';

/**
 * "KPI CARD … Every KPI carries a denominator or a comparison in the note
 *  line. A number alone is not a metric."
 *
 * `note` is therefore required, not optional. "94.2%" tells a principal
 * nothing they can act on; "1,735 of 1,842 present" tells them how many
 * children to ring about.
 */
export interface KpiCardProps {
  label: string;
  value: string;
  /** The denominator or the comparison. Required, on purpose. */
  note: string;
  /** "+1.8%", "-2". Omitted when there is nothing to compare against yet. */
  delta?: string;
  /**
   * Whether the delta is good news. Not inferred from the sign: attendance
   * up is good, at-risk students up is not, and "-2" in the design system's
   * own example is the good one.
   */
  deltaTone?: 'good' | 'bad' | 'neutral';
}

export function KpiCard({ label, value, note, delta, deltaTone = 'neutral' }: KpiCardProps) {
  return (
    <motion.article
      className="kpi"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
    >
      <span className="kpi-label ais-type-section-label">{label}</span>
      <span className="kpi-row">
        {/* 800 weight, -0.5px tracking, from the type tokens: "numerals in
            KPIs and money always 800 weight". */}
        <span className="kpi-value ais-type-metric">{value}</span>
        {delta ? (
          <span className={`kpi-delta kpi-delta--${deltaTone} ais-type-meta`}>{delta}</span>
        ) : null}
      </span>
      <span className="kpi-note ais-type-meta">{note}</span>
    </motion.article>
  );
}
