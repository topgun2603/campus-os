import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import { Card, SectionLabel } from './card.js';

/**
 * "INK PANEL · live, AI or platform … Ink panels mark the three things that
 *  aren't ordinary records: live telemetry, AI output, and platform-side (our)
 *  data."
 *
 * Three kinds and no more. The ink ground is the signal - if a fourth kind of
 * content borrowed it, the ground would stop meaning anything and a parent
 * would have no way to tell a bus's real position from a model's guess.
 *
 * This is `components/InkPanel` moved into the design system layer by
 * S1-WEB-30 rather than replaced by a bare `Card surface="ink"`. The footer
 * below is why: it is a product non-negotiable - "AI proposes, a human
 * commits" - and a rule that lives in a component is a rule a screen cannot
 * forget. Rebuilt from the Tailwind layer, so it holds no values of its own.
 */
export type InkPanelKind = 'live' | 'ai' | 'platform';

const LABEL: Record<InkPanelKind, string> = {
  live: 'LIVE',
  ai: 'AI PROPOSAL',
  platform: 'PLATFORM',
};

export function InkPanel({
  kind,
  title,
  action,
  className,
  children,
}: {
  kind: InkPanelKind;
  title: string;
  /** A link out of the panel: "Fleet map →". */
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card
      surface="ink"
      className={cn('flex flex-col gap-[var(--cos-space-base)]', className)}
      data-kind={kind}
    >
      <header className="flex items-baseline justify-between gap-[var(--cos-space-tight)]">
        {/*
          Lime on ink for AI and platform, soft white for live.

          Lime is reserved: "if it is lime, a human still has to confirm it".
          A bus's real position needs no confirming, so the live panel does not
          borrow the colour that means one is owed.
        */}
        <SectionLabel
          onInk={kind !== 'live'}
          className={kind === 'live' ? 'text-[var(--cos-color-text-on-ink-soft)]' : undefined}
        >
          {title} · {LABEL[kind]}
        </SectionLabel>
        {action ? <span className="text-meta text-ink-muted">{action}</span> : null}
      </header>

      <div>{children}</div>

      {kind === 'ai' ? (
        // The non-negotiable, on the component rather than on each screen: an
        // AI panel always says the thing is a proposal, because a screen that
        // forgets is a screen where a model appears to have decided something.
        <footer className="border-t border-[var(--cos-color-border-on-ink)] pt-[var(--cos-space-tight)] text-meta text-ink-muted">
          Advisory. Nothing is recorded until a named person confirms it.
        </footer>
      ) : null}
    </Card>
  );
}
