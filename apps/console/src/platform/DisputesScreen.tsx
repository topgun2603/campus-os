import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, Label, Skeleton, Textarea } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { DisputeError, NOTE_MIN } from './disputes.source.js';
import type { DisputeSource, RefundDispute } from './disputes.source.js';

/**
 * The platform's refund dispute queue (S3-WEB-16, ADR-0014, owner decision G2).
 *
 * A learner asked for money back outside the network refund policy, so AI
 * School decides. Each row sets the facts beside the request: the purchase and
 * its price, the policy the purchase was sold with (paid on, refundable until)
 * and why the policy refused, the share of the course watched, and the
 * learner's reason in their own words. The API exposes no more about the
 * learner than that, and the screen shows no more (owner C6).
 *
 * Approve refunds in full. Refuse needs a note, because the learner reads it.
 * A 409 means someone else decided first: the screen says the row is stale and
 * refreshes rather than retrying a decision the operator never saw.
 */
export interface DisputesScreenProps {
  source: DisputeSource;
}

type Open = { kind: 'approve' | 'refuse'; dispute: RefundDispute };

export function DisputesScreen({ source }: DisputesScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [rows, setRows] = useState<RefundDispute[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setRows(null);
    source
      .queue()
      .then((list) => {
        if (mine === token.current) setRows(list);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof DisputeError ? error.status : 0);
      });
  }, [source]);

  useEffect(() => load(), [load]);

  const status = disputesStatus({ t, rows, failure, roles: user.roles, onRetry: load });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="disputes">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.disputes.title}</h1>
        <p className="cos-type-body m-0 text-muted-foreground">{t.disputes.lead}</p>
      </header>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="dispute-message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-hidden="true" data-skeleton="disputes">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i}>
                <Card pad="default" className="flex flex-col gap-2">
                  <Skeleton style={{ width: '45%', height: 18 }} />
                  <Skeleton style={{ width: '60%', height: 14 }} />
                  <Skeleton style={{ width: '80%', height: 40 }} />
                  <span className="flex justify-end gap-2">
                    <Skeleton style={{ width: 90, height: 32 }} />
                    <Skeleton style={{ width: 90, height: 32 }} />
                  </span>
                </Card>
              </li>
            ))}
          </ul>
        }
      >
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.disputes.title}>
          {(rows ?? []).map((dispute, index) => (
            <motion.li
              key={dispute.id}
              layout
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: index * 0.02, ease: [0.22, 1, 0.36, 1] }}
              data-dispute={dispute.id}
            >
              <DisputeRow
                dispute={dispute}
                t={t}
                onOpen={(kind) => {
                  setMessage(null);
                  setOpen({ kind, dispute });
                }}
              />
              <AnimatePresence initial={false}>
                {open && open.dispute.id === dispute.id ? (
                  <motion.div
                    key={open.kind}
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <DecisionForm
                      kind={open.kind}
                      dispute={dispute}
                      source={source}
                      t={t}
                      onCancel={() => setOpen(null)}
                      onDecided={(outcome) => {
                        setOpen(null);
                        setMessage(outcome === 'stale' ? t.disputes.stale : t.disputes.decided[outcome]);
                        load();
                      }}
                    />
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </motion.li>
          ))}
        </ul>
      </Screen>
    </div>
  );
}

const day = (iso: string): string => iso.slice(0, 10);

/** Paise as rupees, Indian grouping: 149900 is "₹1,499". */
export const rupees = (paise: number): string =>
  `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Basis points as a percentage: 4250 is "42.5%". */
export const share = (bp: number): string => `${(bp / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;

function DisputeRow({
  dispute,
  t,
  onOpen,
}: {
  dispute: RefundDispute;
  t: Strings;
  onOpen: (kind: Open['kind']) => void;
}) {
  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-2">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          <CardTitle>{dispute.courseTitle}</CardTitle>
          <span className="text-meta text-muted-foreground">{dispute.sellerName}</span>
        </span>
        <span className="flex flex-col items-end gap-1">
          <span className="tabular-nums font-semibold" data-part="amount">
            {rupees(dispute.totalPaise)}
          </span>
          {dispute.policyRefusal ? (
            <Badge tone="pending" data-part="policy-refusal">
              {t.disputes.refusal[dispute.policyRefusal]}
            </Badge>
          ) : null}
        </span>
      </header>
      <dl
        className="m-0 grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-2 text-meta tabular-nums"
        data-part="policy"
      >
        <Fact label={t.disputes.paidOn} value={day(dispute.paidAt)} />
        <Fact label={t.disputes.refundUntil} value={day(dispute.refundUntil)} />
        <Fact label={t.disputes.watched} value={share(dispute.watchedBp)} />
        <Fact label={t.disputes.askedOn} value={day(dispute.createdAt)} />
      </dl>
      <blockquote
        className="m-0 rounded-chip border border-border bg-muted p-3 text-body text-foreground"
        data-part="learner-reason"
      >
        <span className="block text-meta font-semibold text-muted-foreground">{t.disputes.reasonIs}</span>
        {dispute.reason}
      </blockquote>
      <span className="flex flex-wrap justify-end gap-2">
        <Button variant="destructive" size="sm" data-part="refuse" onClick={() => onOpen('refuse')}>
          {t.disputes.refuse}
        </Button>
        <Button size="sm" data-part="approve" onClick={() => onOpen('approve')}>
          {t.disputes.approve}
        </Button>
      </span>
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex flex-col">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 text-foreground">{value}</dd>
    </span>
  );
}

/**
 * Approve (note optional) or refuse (note required).
 *
 * The refusal's note is checked here before anything is sent, and the API
 * checks it again: the first so nobody waits a round trip to be told, the
 * second so nobody can skip the first.
 */
export function DecisionForm({
  kind,
  dispute,
  source,
  t,
  onCancel,
  onDecided,
}: {
  kind: 'approve' | 'refuse';
  dispute: RefundDispute;
  source: DisputeSource;
  t: Strings;
  onCancel: () => void;
  onDecided: (outcome: 'approved' | 'refused' | 'stale') => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const refusing = kind === 'refuse';

  const submit = async () => {
    const text = note.trim();
    if (refusing && text.length < NOTE_MIN) {
      setRefused(t.disputes.noteRequired);
      return;
    }
    if (isOffline()) {
      setRefused(t.disputes.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      if (refusing) await source.decline(dispute.id, text);
      else await source.approve(dispute.id, text || undefined);
      onDecided(refusing ? 'refused' : 'approved');
    } catch (error) {
      const status = error instanceof DisputeError ? error.status : -1;
      if (status === 409) onDecided('stale');
      else if (status === 0) setRefused(t.disputes.offlineAction);
      else if (status === 422 && refusing) setRefused(t.disputes.noteRequired);
      else if (status === 502 || status === 503) setRefused(t.disputes.aggregator);
      else setRefused(t.disputes.decideFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-2 flex flex-col gap-2 rounded-section border border-border bg-card p-4" data-form={kind}>
      <h2 className="cos-type-section-label m-0">
        {refusing ? t.disputes.refuseTitle(dispute.courseTitle) : t.disputes.approveTitle(dispute.courseTitle)}
      </h2>
      <Label htmlFor={`note-${dispute.id}`}>{refusing ? t.disputes.refuseNoteLabel : t.disputes.approveNoteLabel}</Label>
      <Textarea
        id={`note-${dispute.id}`}
        rows={3}
        value={note}
        maxLength={1000}
        required={refusing}
        aria-invalid={refused && refusing ? true : undefined}
        data-field="note"
        onChange={(e) => setNote(e.target.value)}
      />
      <span className="text-meta text-muted-foreground">
        {refusing ? t.disputes.refuseNoteHint : t.disputes.approveNoteHint(rupees(dispute.totalPaise))}
      </span>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {t.disputes.cancel}
        </Button>
        <Button
          size="sm"
          variant={refusing ? 'destructive' : 'default'}
          disabled={busy}
          data-part="confirm"
          onClick={() => void submit()}
        >
          {refusing
            ? busy
              ? t.disputes.refusing
              : t.disputes.confirmRefuse
            : busy
              ? t.disputes.approving
              : t.disputes.confirmApprove}
        </Button>
      </span>
    </section>
  );
}

/** All five states, from what the load produced. */
export function disputesStatus({
  t,
  rows,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  rows: RefundDispute[] | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.disputes.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.disputes.offline : t.disputes.failed,
      wrote: 'nothing',
      traceId: `disputes-${failure}`,
      onRetry,
    };
  }
  if (rows === null) return { kind: 'loading' };
  if (rows.length === 0) return { kind: 'empty', what: t.disputes.emptyWhat, action: t.disputes.emptyAction };
  return { kind: 'ready' };
}
