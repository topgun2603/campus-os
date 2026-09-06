import type { ReactNode } from 'react';

/**
 * "STATUS PILLS · semantic pairs. Tint background + full-strength ink of the
 *  same hue."
 *
 * The six pairs are tokens, so a screen cannot invent a seventh colour for a
 * seventh meaning - which is how a palette becomes forty colours nobody can
 * tell apart.
 */
export type PillTone = 'paid' | 'pending' | 'highRisk' | 'selected' | 'read' | 'skipped';

export function Pill({ tone, children }: { tone: PillTone; children: ReactNode }) {
  return (
    <span className={`pill pill--${tone}`} data-tone={tone}>
      {children}
    </span>
  );
}
