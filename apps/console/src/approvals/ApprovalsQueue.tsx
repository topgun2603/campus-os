import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Badge, Button, Screen, Skeleton, Textarea } from '../ui/index.js';
import type { ScreenStatus } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { ApprovalsError } from './approvals.source.js';
import type { ApprovalRequest, ApprovalSource, Verdict } from './approvals.source.js';

/**
 * What is waiting on you, resolved where it sits.
 *
 * The design system's rule is the whole shape of this screen: "Confirmed
 * actions become their own done state in place - no toasts." A queue that
 * navigated to a detail page to approve one thing and came back would lose
 * the reader's place five times over on a Monday morning, and a toast that
 * says "approved" somewhere else takes the answer with it.
 *
 * So each request expands in place into a reason box, and resolves into a
 * line of its own history. Three things about that are decisions rather
 * than styling.
 *
 * **The reason is the point, not a formality.** A decision cannot be taken
 * twice, so the reason is the only record of why it went the way it did -
 * which is the question an auditor asks. The confirm button is disabled
 * until there is one, and the field opens focused.
 *
 * **Losing the race is shown, not swallowed.** Two heads pressing approve
 * at the same moment is ordinary in a school, and the API refuses the
 * second with a 409. That row says who decided it and stops offering
 * buttons, rather than flashing an error and leaving the reader to guess
 * whether their press counted.
 *
 * **Nothing is removed optimistically.** A row leaves the queue when the
 * server says it left. Removing it on the press and putting it back on a
 * failure is a worse lie than a moment's wait, because the moment it is
 * wrong is the moment somebody has already moved on.
 */
export interface ApprovalsQueueProps {
  source: ApprovalSource;
  /** How many to show before the panel says there are more. */
  limit?: number;
  /**
   * Drawn inside a card that already has the frame, the title and the count
   * (the dashboard's Waiting-on-you card, S4-WEB-26): no border, no heading,
   * and an empty queue says nothing, because the card says it once for every
   * kind of request together.
   */
  bare?: boolean;
  /** Told how many are waiting, or null while unknown or failed. */
  onCount?: (count: number | null) => void;
}

/** A request, plus whatever this session has done to it. */
interface Entry {
  request: ApprovalRequest;
  /** Open, confirming, resolved, or beaten to it by somebody else. */
  state:
    | { kind: 'waiting' }
    | { kind: 'asking'; verdict: Verdict; reason: string }
    | { kind: 'sending'; verdict: Verdict }
    | { kind: 'done'; verdict: Verdict }
    | { kind: 'taken'; by: string | null }
    | { kind: 'failed'; verdict: Verdict; reason: string };
}

const DEFAULT_LIMIT = 5;

/**
 * How long a decided row stays before it leaves.
 *
 * Long enough to read "Approved" and be sure the press landed; short enough
 * that a head of school working down a queue of six is not waiting on it.
 * Removing the row the instant the server answers would make the queue
 * shift under the cursor at the exact moment somebody is reaching for the
 * next one.
 */
const SETTLE_MS = 1600;

/*
 * It is a list of decisions rather than a table of records, and it is laid
 * out that way: one row per thing, the summary reading as a sentence, and
 * the whole interaction on the right-hand end so the eye can run down the
 * list without crossing it.
 */
const LIST = 'm-0 flex list-none flex-col p-0';

/* A hairline between rows and none under the last: the panel's own edge is
   already there, and a second line under it reads as an empty row. */
const ITEM = 'overflow-hidden border-b border-border last:border-b-0';

export function ApprovalsQueue({ source, limit = DEFAULT_LIMIT, bare = false, onCount }: ApprovalsQueueProps) {
  const { user } = useTenant();
  const t = useStrings();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const offline = useOffline();

  const load = useCallback(() => {
    setFailure(null);
    source
      .waiting()
      .then((list) => {
        setEntries(list.map((request) => ({ request, state: { kind: 'waiting' } })));
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        setEntries(null);
        setFailure(error instanceof ApprovalsError ? error.status : 0);
      });
  }, [source]);

  useEffect(load, [load]);

  useEffect(() => {
    onCount?.(entries ? entries.length : null);
  }, [entries, onCount]);

  // Cleared on unmount: a timer that calls setState after the dashboard has
  // gone is a warning in the console and a leak in a long session.
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(
    () => () => {
      for (const timer of timers.current) clearTimeout(timer);
    },
    [],
  );

  const patch = useCallback((id: string, state: Entry['state']) => {
    setEntries((current) =>
      current ? current.map((e) => (e.request.id === id ? { ...e, state } : e)) : current,
    );
  }, []);

  const send = useCallback(
    (entry: Entry, verdict: Verdict, reason: string) => {
      patch(entry.request.id, { kind: 'sending', verdict });
      source
        .decide(entry.request.id, verdict, reason)
        .then((decided) => {
          setEntries((current) =>
            current
              ? current.map((e) =>
                  e.request.id === decided.id
                    ? { request: decided, state: { kind: 'done', verdict } }
                    : e,
                )
              : current,
          );

          // Then it leaves. The row says what happened first, because a
          // row that vanishes on the press leaves the reader unsure
          // whether it was recorded or whether the list simply moved.
          timers.current.push(
            setTimeout(() => {
              setEntries((current) =>
                current ? current.filter((e) => e.request.id !== decided.id) : current,
              );
            }, SETTLE_MS),
          );
        })
        .catch((error: unknown) => {
          const status = error instanceof ApprovalsError ? error.status : 0;
          // 409 is not a failure. It is the other head having pressed the
          // button first, and the row has to say so rather than offering
          // the press again.
          patch(
            entry.request.id,
            status === 409 ? { kind: 'taken', by: null } : { kind: 'failed', verdict, reason },
          );
        });
    },
    [patch, source],
  );

  const status = toStatus({ t, entries, failure, roles: user.roles, onRetry: load });
  if (bare && status.kind === 'empty') return null;
  const shown = (entries ?? []).slice(0, limit);
  const more = Math.max(0, (entries?.length ?? 0) - shown.length);

  return (
    <section
      className={cn(
        'flex flex-col gap-[var(--cos-space-tight)]',
        // Inside the dashboard Waiting-on-you card the card is the frame.
        !bare && 'rounded-card border border-border bg-card p-[var(--cos-space-loose)]',
      )}
      aria-labelledby="queue-title"
    >
      <header
        className={cn(
          'flex items-baseline justify-between gap-[var(--cos-space-base)]',
          bare && 'sr-only',
        )}
      >
        <h2
          id="queue-title"
          className="m-0 font-mono text-label font-bold uppercase tracking-label text-[var(--cos-color-text-faint)]"
        >
          {t.approvals.title}
        </h2>
        {/*
          A count of decisions, not of records. The design system reserves
          badges for "things needing a human", and this is the only number
          on the dashboard that anybody has to act on.
        */}
        {entries && entries.length > 0 ? (
          <span className="text-meta font-medium tabular-nums text-muted-foreground">{t.approvals.counted(entries.length)}</span>
        ) : null}
      </header>

      <Screen
        status={status}
        // Above the queue, not instead of it. A press made now will come back
        // as "did not reach the server" and keep its reason; the banner says
        // why before anybody presses.
        {...(offline && entries && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={
          <ul className={LIST}>
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i} className={cn(ITEM, 'flex flex-col gap-1.5 py-[var(--cos-space-base)]')}>
                <Skeleton width="62%" height={12} />
                <Skeleton width="34%" height={12} />
              </li>
            ))}
          </ul>
        }
      >
        <ul className={LIST}>
          {/*
            Rows leave when the server says they left. initial={false} so the
            queue does not animate itself in on every dashboard load - motion
            on arrival delays the person who came to read it.
          */}
          <AnimatePresence initial={false}>
            {shown.map((entry) => (
              <motion.li
                key={entry.request.id}
                className={ITEM}
                layout
                initial={false}
                exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                <ApprovalRow
                  entry={entry}
                  t={t}
                  onAsk={(verdict) =>
                    patch(entry.request.id, { kind: 'asking', verdict, reason: '' })
                  }
                  onReason={(reason) => {
                    if (entry.state.kind !== 'asking') return;
                    patch(entry.request.id, { ...entry.state, reason });
                  }}
                  onCancel={() => patch(entry.request.id, { kind: 'waiting' })}
                  onConfirm={(verdict, reason) => send(entry, verdict, reason)}
                />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>

        {more > 0 ? <p className="m-0 mt-[var(--cos-space-tight)] text-meta font-medium text-[var(--cos-color-text-faint)]">{t.approvals.andMore(more)}</p> : null}
      </Screen>
    </section>
  );
}

/**
 * One request.
 *
 * Exported and rendered directly by the tests: effects do not run under
 * react-dom/server, so a test that went through the queue would only ever
 * see its loading state. What that leaves uncovered is the wiring, not the
 * row - and the row is where the decisions are.
 */
export function ApprovalRow({
  entry,
  t,
  onAsk,
  onReason,
  onCancel,
  onConfirm,
}: {
  entry: Entry;
  t: Strings;
  onAsk: (verdict: Verdict) => void;
  onReason: (reason: string) => void;
  onCancel: () => void;
  onConfirm: (verdict: Verdict, reason: string) => void;
}) {
  const { request, state } = entry;

  return (
    /*
     * One column on a phone, three from 640px. The amount moves under the
     * summary rather than staying in a column of its own, because three
     * columns inside 360px leaves the summary four words wide - and the
     * summary is the thing being decided.
     *
     * While asking, the reason takes the full width of the row rather than
     * sitting in the right-hand column: a two-line explanation squeezed into
     * a button-width box is a box nobody writes in.
     */
    <article
      className="group grid grid-cols-1 items-start gap-[var(--cos-space-base)] py-[var(--cos-space-base)] sm:grid-cols-[1fr_auto_auto] data-[state=asking]:grid-cols-1"
      data-state={state.kind}
    >
      {/* A row somebody else decided is not an error and is not a live row
          either: it is greyed, keeps its text, and stops offering buttons. */}
      <div className="flex min-w-0 flex-col gap-0.5 group-data-[state=taken]:opacity-60">
        <span className="text-row-title font-semibold tracking-row-title text-foreground">
          {request.summary}
        </span>
        <span className="text-meta font-medium text-[var(--cos-color-text-faint)]">
          {/*
            The module, set as the word a school uses rather than the key.
            It is not decoration: it is the permission that let this person
            see the row, and two people looking at the same dashboard see
            different rows because of it.
          */}
          {moduleName(request.module, t)}
          {request.requestedByLabel ? ` · ${t.approvals.askedBy(request.requestedByLabel)}` : ''}
        </span>
        {/* The requester's own words. Under the summary, because it is
            evidence for the line above rather than a second heading. */}
        {request.reason ? (
          <p
            className="m-0 mt-1.5 max-w-[62ch] text-body text-[var(--cos-color-text-secondary)]"
            data-part="why"
          >
            {request.reason}
          </p>
        ) : null}
      </div>

      {/*
        Money, where money turns on it, set as the figure and not as a
        sentence. It is the fact that decides most of these, and the API
        renders it - a console that divided paise by a hundred itself would
        eventually round differently from the ledger. Tabular, so a column of
        amounts lines up the way a ledger does.
      */}
      {request.amount ? (
        <span
          className="whitespace-nowrap text-row-title font-semibold tabular-nums text-foreground"
          data-part="amount"
        >
          {request.amount}
        </span>
      ) : null}

      <div className="flex min-w-0 justify-start sm:justify-end">
        <Resolution
          state={state}
          request={request}
          t={t}
          onAsk={onAsk}
          onReason={onReason}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      </div>
    </article>
  );
}

/** The right-hand side of a row, which is the whole of the interaction. */
function Resolution({
  state,
  request,
  t,
  onAsk,
  onReason,
  onCancel,
  onConfirm,
}: {
  state: Entry['state'];
  request: ApprovalRequest;
  t: Strings;
  onAsk: (verdict: Verdict) => void;
  onReason: (reason: string) => void;
  onCancel: () => void;
  onConfirm: (verdict: Verdict, reason: string) => void;
}) {
  switch (state.kind) {
    case 'waiting':
      return (
        <div className="flex flex-wrap justify-start gap-[var(--cos-space-tight)] sm:justify-end">
          <Button onClick={() => onAsk('approved')}>{t.approvals.approve}</Button>
          {/*
            Rejecting is destructive, so it is secondary - the design system
            rules out a red-filled button because it is the easiest one to
            hit by accident. The word does the warning.
          */}
          <Button variant="destructive" onClick={() => onAsk('rejected')}>
            {t.approvals.reject}
          </Button>
        </div>
      );

    case 'asking': {
      const ready = state.reason.trim().length > 0;
      return (
        /*
         * A plain form, and the row above it does the moving.
         *
         * This animated itself open from opacity 0 and height 0, which
         * meant the first paint drew an invisible reason box - the field
         * the person had just asked for, parked waiting on an animation
         * frame. The motion.li that holds the row already carries `layout`,
         * so the row grows as this appears and nothing has to start from
         * nothing.
         */
        <form
          className="flex w-full flex-col gap-[var(--cos-space-tight)]"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) onConfirm(state.verdict, state.reason.trim());
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="text-meta font-medium text-muted-foreground">
              {state.verdict === 'approved' ? t.approvals.whyApprove : t.approvals.whyReject}
            </span>
            <Textarea
              value={state.reason}
              onChange={(e) => onReason(e.target.value)}
              rows={2}
              // The field a person came here to fill. Autofocus inside an
              // expanding row is not a grab - the row only expands because
              // they pressed the button above it.
              autoFocus
              placeholder={t.approvals.reasonPlaceholder}
            />
          </label>
          <div className="flex flex-wrap justify-start gap-[var(--cos-space-tight)] sm:justify-end">
            <Button type="submit" disabled={!ready} variant={state.verdict === 'rejected' ? 'destructive' : 'default'}>
              {state.verdict === 'approved' ? t.approvals.confirmApprove : t.approvals.confirmReject}
            </Button>
            <Button variant="secondary" onClick={onCancel}>
              {t.approvals.cancel}
            </Button>
          </div>
          {/*
            Said before the press, not after. A decision cannot be taken
            twice, and somebody about to press a button they cannot undo
            should be told that while they can still stop.
          */}
          <p className="m-0 text-meta font-medium text-[var(--cos-color-text-faint)]">{t.approvals.oncePressed}</p>
        </form>
      );
    }

    case 'sending':
      return (
        <span className="self-center text-meta font-medium text-muted-foreground" role="status">
          {state.verdict === 'approved' ? t.approvals.approving : t.approvals.rejecting}
        </span>
      );

    case 'done':
      return (
        /*
         * The button became its own confirmation, which is the rule.
         *
         * A rejection is a decision and not a failure, so it takes the
         * neutral tone rather than the high-risk one. The red in this
         * product means "something is wrong"; a head of school declining a
         * waiver has done their job.
         */
        <Badge tone={state.verdict === 'approved' ? 'paid' : 'skipped'}>
          {state.verdict === 'approved' ? t.approvals.approved : t.approvals.rejected}
        </Badge>
      );

    case 'taken':
      return (
        <span className="self-center text-meta font-medium text-muted-foreground" role="status">
          {t.approvals.alreadyDecided(state.by ?? request.decidedByLabel ?? t.approvals.somebody)}
        </span>
      );

    case 'failed':
      return (
        <div className="flex items-center gap-[var(--cos-space-tight)] text-destructive">
          <span className="text-meta font-medium">{t.approvals.didNotSend}</span>
          <Button variant="secondary" onClick={() => onConfirm(state.verdict, state.reason)}>
            {t.approvals.tryAgain}
          </Button>
        </div>
      );

    default: {
      const unhandled: never = state;
      throw new Error(`Unhandled row state: ${JSON.stringify(unhandled)}`);
    }
  }
}

/**
 * Which of the five states the panel is in.
 *
 * Exported and kept apart from the component for the same reason the
 * roster's is: this is the part with the decisions in it. An empty queue is
 * good news and is written as good news - "nothing is waiting on you" - and
 * not as the absence of data.
 */
export function toStatus({
  t,
  entries,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  entries: Entry[] | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return {
        kind: 'noPermission',
        module: t.approvals.title.toLowerCase(),
        roles: [...roles],
        onRefused: () => undefined,
      };
    }
    return {
      kind: 'error',
      what: t.approvals.failed,
      // A queue is a read. Nothing was written, and saying so is free -
      // it is also the first thing somebody asks after pressing approve.
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }

  if (!entries) return { kind: 'loading' };

  if (entries.length === 0) {
    return {
      kind: 'empty',
      // Not "no approvals". An empty queue means somebody is up to date,
      // and a head of school reading their dashboard should be told that
      // rather than shown a grey box.
      what: t.approvals.allClear,
      action: t.approvals.refresh,
      onAction: onRetry,
    };
  }

  return { kind: 'ready' };
}

/** Whether the browser says it has no connection, kept current by its own events. */
function useOffline(): boolean {
  const [offline, setOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false,
  );
  useEffect(() => {
    const down = () => setOffline(true);
    const up = () => setOffline(false);
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, []);
  return offline;
}

/**
 * 'invoicing_payments' -> the school's word for it.
 *
 * The key is a permission module and the reader is a head of school. Naming
 * the module matters - it is why this row is on their dashboard and not on
 * somebody else's - but naming it in snake case makes the queue read like a
 * log file.
 */
export function moduleName(key: string, t: Strings): string {
  return t.approvals.modules[key] ?? key.replaceAll('_', ' ');
}
