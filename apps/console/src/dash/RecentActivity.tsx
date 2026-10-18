import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Bot, Cog, ShieldAlert } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Avatar } from '../ui/index.js';
import { GoLink } from '../lib/go.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { ActorPill, when } from '../audit/AuditScreen.js';
import { ActivityError, type ActivityEntry, type ActivitySource } from './activity.source.js';

/**
 * Recent activity: the newest few events of the audit trail.
 *
 * The trail is the only honest source for "what has been happening" - every
 * mutation writes one in the same transaction, so nothing that happened is
 * missing from it and nothing in it did not happen. Anything else would be a
 * second, smaller history that disagrees with the first.
 *
 * It loads, fails and empties on its own, like the approval queue beside it.
 * A trail that cannot be read is no reason to hide the school's attendance,
 * and a role without the audit module still has a dashboard - it is told
 * this panel is not part of its role, in the panel, and nothing else moves.
 *
 * Each row is a link to the audit screen, through the router, because that is
 * where the event can be opened and its before and after read - with the
 * field mask the API applies there.
 */
export const ACTIVITY_LIMIT = 6;

/** Where a row goes. The trail lives on the governance screen. */
export const AUDIT_PATH = '/governance';

export function RecentActivity({
  source,
  limit = ACTIVITY_LIMIT,
}: {
  source: ActivitySource;
  limit?: number;
}) {
  const { user } = useTenant();
  const t = useStrings();
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);

  const load = useCallback(() => {
    setFailure(null);
    setEntries(null);
    source
      .recent(limit)
      .then((list) => setEntries(list.slice(0, limit)))
      .catch((error: unknown) => {
        setFailure(error instanceof ActivityError ? error.status : 0);
        setOffline(isOffline());
      });
  }, [source, limit]);

  useEffect(load, [load]);

  // Back online after a failure that was the network's: try again without
  // asking, because the reader did nothing wrong and should not have to.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const back = () => {
      setOffline(false);
      if (failure !== null) load();
    };
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [failure, load]);

  const status = activityStatus({ t, entries, failure, offline, roles: user.roles, onRetry: load });

  return (
    <Screen
      status={status}
      // The skeleton is the list it stands in for: the same rows, the same
      // avatar circle and two lines, so nothing shifts when the trail lands.
      skeleton={
        <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-hidden="true">
          {Array.from({ length: limit }, (_, i) => (
            <li key={i} data-skeleton="activity" className="flex items-start gap-3 rounded-inner px-2 py-2">
              <span className="size-8 shrink-0 rounded-full bg-muted" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">
                <Skeleton width={`${70 - (i % 3) * 12}%`} height={13} />
                <Skeleton width="38%" height={11} />
              </span>
            </li>
          ))}
        </ul>
      }
    >
      {entries ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label={t.dash.recentActivity}>
          {entries.map((entry, index) => (
            <motion.li
              key={entry.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: index * 0.03, ease: [0.22, 1, 0.36, 1] }}
            >
              <ActivityRow entry={entry} t={t} />
            </motion.li>
          ))}
        </ul>
      ) : null}
    </Screen>
  );
}

/** One event: who, what and when, in words, linking to the trail. */
export function ActivityRow({ entry, t }: { entry: ActivityEntry; t: Strings }) {
  const who = actorName(entry, t);
  return (
    <GoLink
      to={AUDIT_PATH}
      className="group flex items-start gap-3 rounded-inner px-2 py-2 text-inherit no-underline transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={t.dash.activityOpen(whatHappened(entry), who)}
      data-activity={entry.id}
    >
      <ActorMark entry={entry} who={who} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body font-semibold leading-snug">{whatHappened(entry)}</span>
        <span className="text-meta text-muted-foreground">
          {who}
          {entry.actorRole ? ` · ${entry.actorRole}` : ''}
          {' · '}
          <time dateTime={entry.occurredAt}>{when(entry.occurredAt)}</time>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2 pt-0.5">
        <ActorPill entry={entry} />
        <ArrowRight
          aria-hidden="true"
          className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      </span>
    </GoLink>
  );
}

/**
 * The face beside the line.
 *
 * Initials for a person, a mark for the system and for a model - the
 * non-negotiable is that a model proposes and a human commits, and a list
 * where the two look alike is a list that cannot show it held.
 */
function ActorMark({ entry, who }: { entry: ActivityEntry; who: string }) {
  const icon =
    entry.impersonatedBy ? (
      <ShieldAlert className="size-4" />
    ) : entry.actorKind === 'ai' ? (
      <Bot className="size-4" />
    ) : entry.actorKind === 'system' ? (
      <Cog className="size-4" />
    ) : null;
  if (!icon) return <Avatar name={who} size="sm" className="size-8 shrink-0" />;
  return (
    <span
      className={
        entry.impersonatedBy
          ? 'flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--ais-pill-high-risk-bg)] text-[var(--ais-pill-high-risk-ink)]'
          : 'flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground'
      }
      aria-hidden="true"
    >
      {icon}
    </span>
  );
}

/**
 * What happened, as a sentence.
 *
 * The summary the API wrote when it happened, as the audit screen shows it.
 * Where an event has none, its action key read as words - "invoice voided"
 * rather than "invoice.voided", which is a string from the code and not
 * something a school says.
 */
export function whatHappened(entry: ActivityEntry): string {
  if (entry.summary && entry.summary.trim()) return entry.summary;
  const words = entry.action.replace(/[._]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : entry.entityType;
}

/** Who did it: the name kept on the event, or what kind of actor it was. */
export function actorName(entry: ActivityEntry, t: Strings): string {
  if (entry.actorLabel) return entry.actorLabel;
  if (entry.actorKind === 'ai') return 'AI';
  if (entry.actorKind === 'system') return t.audit.system;
  return t.dash.someone;
}

/**
 * Which of the five states the panel is in.
 *
 * Exported so the tests can hold each one, which react-dom/server cannot
 * reach through the effect.
 */
export function activityStatus({
  t,
  entries,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  entries: ActivityEntry[] | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return {
        kind: 'noPermission',
        // The audit trail's own name, so the refusal names the thing that was
        // refused rather than "the dashboard", which they can plainly see.
        module: t.audit.title.toLowerCase(),
        roles: [...roles],
        onRefused: () => undefined,
      };
    }
    return {
      kind: 'error',
      // Offline is said as offline. "Could not be loaded" sends somebody to
      // report a fault that is their Wi-Fi.
      what: offline ? t.dash.activityOffline : t.dash.activityFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!entries) return { kind: 'loading' };
  if (entries.length === 0) {
    return {
      kind: 'empty',
      what: t.dash.noActivity,
      action: t.dash.activityRefresh,
      onAction: onRetry,
      note: t.dash.noActivityLead,
    };
  }
  return { kind: 'ready' };
}

/** `=== false`: a renderer with no browser is not offline. */
function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}
