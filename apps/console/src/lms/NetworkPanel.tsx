import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import type { Strings } from '../i18n/strings.js';
import { isOffline } from './LibraryPanel.js';
import { LmsError, LmsWriteError } from './lms.source.js';
import type { NetworkSource, NetworkStatus, ReviewState } from './network.source.js';

/**
 * A course's place on the network catalogue, on the school's side (S3-WEB-14).
 *
 * It answers four questions in order: where is the review, what did our
 * reviewer say, what can I do now, and what did the last attempt do. The
 * action is derived from the state, never from a role name: offering and
 * withdrawing are the same cell as pricing (A on Smart LMS), which the
 * authoring screen has already read from the person's grants.
 */
const TONE: Record<ReviewState, 'paid' | 'pending' | 'highRisk' | 'selected' | 'read' | 'skipped'> = {
  not_submitted: 'skipped',
  pending: 'pending',
  approved: 'paid',
  rejected: 'highRisk',
  changed: 'selected',
  withdrawn: 'skipped',
};

/** A day, as the API's ISO timestamp gives it. Not a locale format: the API's date is the record. */
const day = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');

/** What the panel does, from the state. Pure, so a test can hold the table. */
export function networkAction(state: ReviewState): 'offer' | 'resubmit' | 'withdraw' | null {
  switch (state) {
    case 'not_submitted':
    case 'withdrawn':
      return 'offer';
    case 'rejected':
    case 'changed':
      return 'resubmit';
    case 'pending':
    case 'approved':
      return 'withdraw';
  }
}

/** All five states, from what the load produced. */
export function networkStatus({
  t,
  status,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  status: NetworkStatus | null | undefined;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.network.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 ? t.network.offline : t.network.failed,
      wrote: 'nothing',
      traceId: `network-${failure}`,
      onRetry,
    };
  }
  if (status === undefined) return { kind: 'loading' };
  if (status === null) {
    return { kind: 'empty', what: t.network.needsPrice, action: t.states.retry, onAction: onRetry };
  }
  return { kind: 'ready' };
}

export function NetworkPanel({
  source,
  courseId,
  mayApprove,
  t,
}: {
  source: NetworkSource;
  courseId: string;
  mayApprove: boolean;
  t: Strings;
}) {
  const { user } = useTenant();
  const [status, setStatus] = useState<NetworkStatus | null | undefined>(undefined);
  const [failure, setFailure] = useState<number | null>(null);
  const [busy, setBusy] = useState<'offer' | 'withdraw' | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailure(null);
    setStatus(undefined);
    let live = true;
    source
      .status(courseId)
      .then((found) => {
        if (live) setStatus(found);
      })
      .catch((error: unknown) => {
        if (live) setFailure(error instanceof LmsError ? error.status : 0);
      });
    return () => {
      live = false;
    };
  }, [source, courseId]);

  useEffect(() => load(), [load]);

  const act = (what: 'offer' | 'withdraw') => {
    if (!mayApprove || busy) return;
    setBusy(what);
    setRefusal(null);
    (what === 'offer' ? source.offer(courseId) : source.withdraw(courseId))
      .then((done) => setStatus(done))
      .catch((error: unknown) => {
        if (!(error instanceof LmsError) || error.status === 0) {
          setRefusal(t.network.notSentOffline);
        } else if (error.status === 409 && !(error instanceof LmsWriteError && error.said)) {
          // Somebody (or a lesson edit) moved the state first: show the truth.
          setRefusal(t.network.conflict);
          load();
        } else {
          setRefusal(error instanceof LmsWriteError && error.said ? error.said : t.network.refused);
        }
      })
      .finally(() => setBusy(null));
  };

  const view = networkStatus({ t, status, failure, roles: user.roles, onRetry: load });
  const offline = isOffline();
  const action = status ? networkAction(status.reviewState) : null;

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="network">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t.network.heading}</CardTitle>
        {status ? (
          <Badge tone={TONE[status.reviewState]} data-part="network-badge">
            {t.network.badge[status.reviewState]}
          </Badge>
        ) : null}
      </header>
      <p className="m-0 text-meta text-muted-foreground">{t.network.lead}</p>

      <Screen
        status={view}
        {...(offline && status ? { offline: { since: new Date() } } : {})}
        skeleton={
          <div className="flex flex-col gap-2" aria-hidden="true" data-skeleton="network">
            <Skeleton width="55%" height={18} />
            <Skeleton width="35%" height={14} />
            <span className="flex justify-end">
              <Skeleton width={160} height={32} />
            </span>
          </div>
        }
      >
        {status ? (
          <div className="flex flex-col gap-3" data-part="network-state" data-state={status.reviewState}>
            <p className="m-0 text-body text-foreground">{t.network.state[status.reviewState]}</p>
            <p className="m-0 text-meta tabular-nums text-muted-foreground">
              {[
                t.network.revision(status.revision),
                status.submittedAt ? t.network.submittedAt(day(status.submittedAt)) : '',
                status.reviewedAt ? t.network.reviewedAt(day(status.reviewedAt)) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>

            <AnimatePresence initial={false}>
              {status.reviewNote ? (
                <motion.blockquote
                  key="note"
                  data-part="review-note"
                  className="m-0 rounded-chip border border-border bg-muted p-3 text-body text-foreground"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                >
                  <span className="block text-meta font-semibold text-muted-foreground">
                    {t.network.noteHeading}
                  </span>
                  {status.reviewNote}
                </motion.blockquote>
              ) : null}
            </AnimatePresence>

            {refusal ? (
              <p className="m-0 text-meta text-destructive" role="alert" data-part="network-refused">
                {refusal}
              </p>
            ) : null}

            {!mayApprove ? (
              <p className="m-0 text-meta text-muted-foreground" data-part="network-needs-approver">
                {t.network.needsApprover}
              </p>
            ) : null}

            <span className="flex flex-wrap justify-end gap-2">
              {action === 'withdraw' ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!mayApprove || busy !== null}
                  onClick={() => act('withdraw')}
                  data-part="network-withdraw"
                >
                  {busy === 'withdraw' ? t.network.withdrawing : t.network.withdraw}
                </Button>
              ) : null}
              {action === 'offer' || action === 'resubmit' ? (
                <Button
                  size="sm"
                  disabled={!mayApprove || busy !== null}
                  onClick={() => act('offer')}
                  data-part={action === 'resubmit' ? 'network-resubmit' : 'network-offer'}
                >
                  {busy === 'offer'
                    ? t.network.working
                    : action === 'resubmit'
                      ? t.network.resubmit
                      : t.network.offer}
                </Button>
              ) : null}
            </span>
          </div>
        ) : null}
      </Screen>
    </Card>
  );
}
