import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, Field, Input, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableWrapper, Textarea } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { ACCOUNT_SHAPE, CommissionError, MAX_GST_RATE_BP, MAX_RATE_BP } from './commission.source.js';
import type {
  CommissionOverview,
  CommissionProposal,
  CommissionRate,
  CommissionSource,
  ProposeCommissionRate,
} from './commission.source.js';

/**
 * The network commission rate (S2-PAY-16, ADR-0015).
 *
 * What the platform takes from a network course sale, set by two operators:
 * one proposes a rate from a later moment, a different one approves it. The
 * screen shows the rate new orders take now, the proposal waiting (with
 * approve for anybody but its proposer, and withdraw), a form to propose,
 * and every rate there has been.
 *
 * A 409 means somebody else decided the proposal first, or it lapsed: the
 * screen reloads rather than retrying, because a retry would decide
 * something the operator did not see.
 */
export interface CommissionScreenProps {
  source: CommissionSource;
}

export function CommissionScreen({ source }: CommissionScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [overview, setOverview] = useState<CommissionOverview | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setOverview(null);
    source
      .overview()
      .then((data) => {
        if (mine === token.current) setOverview(data);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof CommissionError ? error.status : 0);
      });
  }, [source]);

  useEffect(() => load(), [load]);

  const status = commissionStatus({ t, overview, failure, roles: user.roles, onRetry: load });
  const done = (said: string) => {
    setMessage(said);
    load();
  };

  return (
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-screen="commission">
      <header className="flex flex-col gap-1">
        <h1 className="ais-type-page-title m-0">{t.commission.title}</h1>
        <p className="ais-type-body m-0 text-muted-foreground">{t.commission.lead}</p>
      </header>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="commission-message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-2" aria-hidden="true" data-skeleton="commission">
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton style={{ width: '30%', height: 18 }} />
              <Skeleton style={{ width: '55%', height: 28 }} />
            </Card>
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton style={{ width: '40%', height: 18 }} />
              <Skeleton style={{ width: '100%', height: 120 }} />
            </Card>
          </div>
        }
      >
        {overview ? (
          <motion.div
            className="flex min-w-0 flex-col gap-[var(--ais-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <InForce rate={overview.inForce ?? null} t={t} />
            <AnimatePresence initial={false}>
              {overview.pending ? (
                <motion.div
                  key={overview.pending.id}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <Pending proposal={overview.pending} source={source} t={t} onDone={done} />
                </motion.div>
              ) : null}
            </AnimatePresence>
            <ProposeForm source={source} t={t} onDone={done} />
            <History rates={overview.rates} t={t} />
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

/** Basis points as a percentage, two places: 1050 is "10.50%". */
export const pct = (bp: number): string => `${(bp / 100).toFixed(2)}%`;
const when = (iso: string): string => iso.slice(0, 16).replace('T', ' ');

function InForce({ rate, t }: { rate: CommissionRate | null; t: Strings }) {
  return (
    <Card pad="default" className="flex flex-col gap-1" data-part="in-force">
      <CardTitle>{t.commission.inForce}</CardTitle>
      {rate ? (
        <>
          <span className="ais-type-page-title tabular-nums" data-part="in-force-rate">
            {pct(rate.rateBp)}
          </span>
          <span className="text-meta text-muted-foreground tabular-nums">
            {t.commission.terms(pct(rate.gstRateBp), rate.platformAccountRef ?? t.commission.noAccount, when(rate.effectiveFrom))}
          </span>
        </>
      ) : (
        <span className="text-body text-muted-foreground">{t.commission.noneInForce}</span>
      )}
    </Card>
  );
}

function Pending({
  proposal,
  source,
  t,
  onDone,
}: {
  proposal: CommissionProposal;
  source: CommissionSource;
  t: Strings;
  onDone: (message: string) => void;
}) {
  const [busy, setBusy] = useState<'approve' | 'withdraw' | null>(null);
  const [refused, setRefused] = useState<string | null>(null);

  const act = async (kind: 'approve' | 'withdraw') => {
    if (isOffline()) {
      setRefused(t.commission.offlineAction);
      return;
    }
    setBusy(kind);
    setRefused(null);
    try {
      if (kind === 'approve') await source.approve(proposal.id);
      else await source.withdraw(proposal.id);
      onDone(kind === 'approve' ? t.commission.approved : t.commission.withdrawn);
    } catch (error) {
      if (error instanceof CommissionError && error.status === 409) onDone(t.commission.stale);
      else if (error instanceof CommissionError && error.status === 0) setRefused(t.commission.offlineAction);
      else if (error instanceof CommissionError && error.status === 403) setRefused(t.commission.ownProposal);
      else setRefused(t.commission.actFailed);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card pad="default" className="flex flex-col gap-2" data-part="pending" data-proposal={proposal.id}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <CardTitle>{t.commission.pendingTitle(pct(proposal.rateBp), when(proposal.effectiveFrom))}</CardTitle>
        <Badge tone="pending">{t.commission.state.pending}</Badge>
      </header>
      <p className="m-0 text-meta tabular-nums text-muted-foreground">
        {t.commission.terms(pct(proposal.gstRateBp), proposal.platformAccountRef ?? t.commission.noAccount, when(proposal.effectiveFrom))}
      </p>
      <p className="m-0 text-meta text-muted-foreground">
        {t.commission.proposedBy(proposal.proposedBy, when(proposal.proposedAt), when(proposal.expiresAt))}
      </p>
      <blockquote className="m-0 rounded-chip border border-border bg-muted p-3 text-body text-foreground" data-part="note">
        {proposal.note}
      </blockquote>
      {proposal.canApprove ? null : (
        <p className="m-0 text-meta text-muted-foreground" data-part="yours">
          {t.commission.waitingOnAnother}
        </p>
      )}
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" disabled={busy !== null} data-part="withdraw" onClick={() => void act('withdraw')}>
          {busy === 'withdraw' ? t.commission.working : t.commission.withdraw}
        </Button>
        {proposal.canApprove ? (
          <Button size="sm" disabled={busy !== null} data-part="approve" onClick={() => void act('approve')}>
            {busy === 'approve' ? t.commission.working : t.commission.approve}
          </Button>
        ) : null}
      </span>
    </Card>
  );
}

/** What the form holds, as typed. */
export interface ProposeDraft {
  ratePercent: string;
  gstPercent: string;
  account: string;
  /** A `datetime-local` value, in the operator's own time zone. */
  effectiveFrom: string;
  note: string;
}

/**
 * The draft as the API's body, or the first thing wrong with it.
 *
 * The API checks all of it again; this is so an operator is told before a
 * round trip, in words, rather than after one in a status code.
 */
export function proposalFromDraft(
  draft: ProposeDraft,
  now: number = Date.now(),
): { body: ProposeCommissionRate } | { problem: keyof Strings['commission']['problems'] } {
  const rateBp = Math.round(Number(draft.ratePercent) * 100);
  if (draft.ratePercent.trim() === '' || !Number.isFinite(rateBp) || rateBp < 0 || rateBp > MAX_RATE_BP) {
    return { problem: 'rate' };
  }
  const gstRateBp = draft.gstPercent.trim() === '' ? 1800 : Math.round(Number(draft.gstPercent) * 100);
  if (!Number.isFinite(gstRateBp) || gstRateBp < 0 || gstRateBp > MAX_GST_RATE_BP) return { problem: 'gst' };
  const account = draft.account.trim();
  if (account && !ACCOUNT_SHAPE.test(account)) return { problem: 'account' };
  if (rateBp > 0 && !account) return { problem: 'needsAccount' };
  const from = new Date(draft.effectiveFrom);
  if (!draft.effectiveFrom || Number.isNaN(from.getTime()) || from.getTime() <= now) return { problem: 'start' };
  const note = draft.note.trim();
  if (note.length < 3) return { problem: 'note' };
  return {
    body: {
      rateBp,
      gstRateBp,
      ...(account ? { platformAccountRef: account } : {}),
      effectiveFrom: from.toISOString(),
      note,
    },
  };
}

const EMPTY: ProposeDraft = { ratePercent: '', gstPercent: '18', account: '', effectiveFrom: '', note: '' };

function ProposeForm({
  source,
  t,
  onDone,
}: {
  source: CommissionSource;
  t: Strings;
  onDone: (message: string) => void;
}) {
  const [draft, setDraft] = useState<ProposeDraft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const set = (key: keyof ProposeDraft) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [key]: e.target.value }));

  const submit = async () => {
    const made = proposalFromDraft(draft);
    if ('problem' in made) {
      setRefused(t.commission.problems[made.problem]);
      return;
    }
    if (isOffline()) {
      setRefused(t.commission.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      await source.propose(made.body);
      setDraft(EMPTY);
      onDone(t.commission.proposed);
    } catch (error) {
      if (error instanceof CommissionError && error.status === 0) setRefused(t.commission.offlineAction);
      else if (error instanceof CommissionError && error.status === 403) setRefused(t.commission.mayNotPropose);
      else if (error instanceof CommissionError && (error.status === 409 || error.status === 422 || error.status === 400)) {
        setRefused(error.said || t.commission.actFailed);
      } else setRefused(t.commission.actFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card pad="default" className="flex flex-col gap-3" data-form="propose">
      <CardTitle>{t.commission.proposeTitle}</CardTitle>
      <p className="m-0 text-meta text-muted-foreground">{t.commission.proposeLead}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t.commission.rateLabel} hint={t.commission.rateHint}>
          <Input inputMode="decimal" value={draft.ratePercent} data-field="rate" onChange={set('ratePercent')} />
        </Field>
        <Field label={t.commission.gstLabel}>
          <Input inputMode="decimal" value={draft.gstPercent} data-field="gst" onChange={set('gstPercent')} />
        </Field>
        <Field label={t.commission.accountLabel} hint={t.commission.accountHint}>
          <Input value={draft.account} maxLength={120} data-field="account" onChange={set('account')} />
        </Field>
        <Field label={t.commission.startLabel} hint={t.commission.startHint}>
          <Input type="datetime-local" value={draft.effectiveFrom} data-field="start" onChange={set('effectiveFrom')} />
        </Field>
      </div>
      <Field label={t.commission.noteLabel}>
        <Textarea rows={2} maxLength={500} value={draft.note} data-field="note" onChange={set('note')} />
      </Field>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end">
        <Button size="sm" disabled={busy} data-part="propose" onClick={() => void submit()}>
          {busy ? t.commission.working : t.commission.propose}
        </Button>
      </span>
    </Card>
  );
}

const TONE: Record<CommissionRate['status'], 'paid' | 'pending' | 'skipped'> = {
  in_force: 'paid',
  scheduled: 'pending',
  past: 'skipped',
};

function History({ rates, t }: { rates: CommissionRate[]; t: Strings }) {
  return (
    <section className="flex flex-col gap-2" data-part="history">
      <h2 className="ais-type-section-label m-0">{t.commission.historyTitle}</h2>
      <TableWrapper>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.commission.colRate}</TableHead>
              <TableHead>{t.commission.colFrom}</TableHead>
              <TableHead>{t.commission.colStatus}</TableHead>
              <TableHead>{t.commission.colDecided}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rates.map((rate) => (
              <TableRow key={rate.id} data-rate={rate.id}>
                <TableCell className="tabular-nums">{pct(rate.rateBp)}</TableCell>
                <TableCell className="tabular-nums">{when(rate.effectiveFrom)}</TableCell>
                <TableCell>
                  <Badge tone={TONE[rate.status]}>{t.commission.rateStatus[rate.status]}</Badge>
                </TableCell>
                <TableCell>{rate.decidedBy}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableWrapper>
    </section>
  );
}

/** All five states, from what the load produced. */
export function commissionStatus({
  t,
  overview,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  overview: CommissionOverview | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.commission.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.commission.offline : t.commission.failed,
      wrote: 'nothing',
      traceId: `commission-${failure}`,
      onRetry,
    };
  }
  if (overview === null) return { kind: 'loading' };
  if (overview.rates.length === 0 && !overview.pending) {
    return { kind: 'empty', what: t.commission.emptyWhat, action: t.commission.emptyAction };
  }
  return { kind: 'ready' };
}
