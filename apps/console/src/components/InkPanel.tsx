import type { ReactNode } from 'react';

/**
 * "INK PANEL · live, AI or platform … Ink panels mark the three things that
 *  aren't ordinary records: live telemetry, AI output, and platform-side (our)
 *  data."
 *
 * Three kinds and no more. The ink ground is the signal - if a fourth kind of
 * content borrowed it, the ground would stop meaning anything and a parent
 * would have no way to tell a bus's real position from a model's guess.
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
  children,
}: {
  kind: InkPanelKind;
  title: string;
  /** A link out of the panel: "Fleet map →". */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`ink-panel ink-panel--${kind}`} data-kind={kind}>
      <header className="ink-panel-head">
        <span className="ink-panel-label ais-type-section-label">
          {title} · {LABEL[kind]}
        </span>
        {action ? <span className="ink-panel-action ais-type-meta">{action}</span> : null}
      </header>
      <div className="ink-panel-body">{children}</div>
      {kind === 'ai' ? (
        // The non-negotiable, on the component rather than on each screen: an
        // AI panel always says the thing is a proposal, because a screen that
        // forgets is a screen where a model appears to have decided something.
        <footer className="ink-panel-foot ais-type-meta">
          Advisory. Nothing is recorded until a named person confirms it.
        </footer>
      ) : null}
    </section>
  );
}
