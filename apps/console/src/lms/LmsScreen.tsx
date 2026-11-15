import { useStrings } from '../i18n/context.js';
import { ChannelPanel } from './ChannelPanel.js';
import { LibraryPanel } from './LibraryPanel.js';
import type { LmsSource } from './lms.source.js';

/**
 * Smart LMS, /lms: the handoff's "Library tabs + classroom channel".
 *
 * Two halves side by side, as the prototype draws them - the open content
 * network on the left and the closed classroom space on the right - and two
 * halves that load, fail and empty on their own. A library that cannot be read
 * is no reason to hide the class channel, and a teacher with no channel yet
 * still has a library.
 *
 * The route is gated on `smart_lms`, the library's cell; the channel half is
 * `chat` (ADR-0035). A refusal of either half is drawn in that half, naming
 * what was refused.
 */
export function LmsScreen({ source }: { source: LmsSource }) {
  const t = useStrings();
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="lms">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.lms.title}</h1>
        <p className="m-0 mt-1 text-body text-muted-foreground">{t.lms.lead}</p>
      </header>
      <div className="grid items-start gap-[var(--cos-space-base)] xl:grid-cols-[minmax(0,1.35fr)_minmax(360px,1fr)]">
        <LibraryPanel source={source} />
        <ChannelPanel source={source} />
      </div>
    </div>
  );
}
