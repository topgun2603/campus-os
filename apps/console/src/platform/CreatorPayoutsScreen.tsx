import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowLeft, BadgeIndianRupee, Flag, Hourglass } from 'lucide-react';
import { DataTable, Screen, Skeleton, type Column, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, Label, StatCard, StatRow, Textarea } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { CreatorPayoutsStrings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { rupees } from './MarketplaceScreen.js';
import { FLAG_MIN, PayoutsError } from './payouts.source.js';
import type { CreatorPayout, PayoutState, PayoutsSource } from './payouts.source.js';

/**
 * Creator payouts (S4-WEB-17, ADR-0020), on the creator_payouts cell.
 *
 * Every creator's payout lines as the platform sees them: copied from the
 * creator's own tenant after each settlement import, failed and reversed
 * first. A line that failed, was reversed, or reached the bank short of its
 * net is drawn as needing follow-up, so the few that matter are found
 * without reading every row. Picking a creator narrows the list to their
 * statement. A flag marks a line for whoever picks it up and moves nothing;
 * the money is the aggregator's to settle (ADR-0015).
 */
export interface CreatorPayoutsScreenProps {
  source: PayoutsSource;
}

type Tab = 'all' | PayoutState;
const TABS: readonly Tab[] = ['all', 'failed', 'reversed', 'pending', 'settled'];
type Creator = { id: string; name: string };

const day = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');

/** Failed, reversed, or settled for less than the creator's net. */
export const needsFollowUp = (p: CreatorPayout): boolean =>
  p.state === 'failed' || p.state === 'reversed' || (p.settledPaise != null && p.settledPaise < p.netPaise);

export function CreatorPayoutsScreen({ source }: CreatorPayoutsScreenProps) {
  const t = useStrings().payouts;
  const { user } = useTenant();
  const [tab, setTab] = useState<Tab>('all');
  const [creator, setCreator] = useState<Creator | null>(null);
  const [lines, setLines] = useState<CreatorPayout[] | null>(null);
  const [everything, setEverything] = useState<CreatorPayout[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [flagging, setFlagging] = useState<CreatorPayout | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(
    (which: Tab, who: Creator | null) => {
      const mine = ++token.current;
      setFailure(null);
      setLines(null);
      const scope = who ? { sellerTenantId: who.id } : {};
      source
        .list(which === 'all' ? scope : { ...scope, state: which })
        .then((rows) => {
          if (mine === token.current) setLines(rows);
        })
        .catch((error: unknown) => {
          if (mine === token.current) setFailure(error instanceof PayoutsError ? error.status : 0);
        });
      // The headline numbers read every line in scope, whatever the tab.
      source.list(scope).then(
        (rows) => mine === token.current && setEverything(rows),
        () => mine === token.current && setEverything(null),
      );
    },
    [source],
  );

  useEffect(() => load(tab, creator), [load, tab, creator]);

  const totals = useMemo(() => {
    if (!everything) return null;
    const pending = everything.filter((p) => p.state === 'pending');
    const settled = everything.filter((p) => p.state === 'settled');
    const attention = everything.filter(needsFollowUp);
    return {
      attention: attention.length,
      attentionFlagged: attention.filter((p) => p.flaggedAt).length,
      pendingNet: pending.reduce((n, p) => n + p.netPaise, 0),
      pendingCount: pending.length,
      settledNet: settled.reduce((n, p) => n + p.netPaise, 0),
      settledCount: settled.length,
      flagged: everything.filter((p) => p.flaggedAt).length,
    };
  }, [everything]);

  const columns = useMemo<Column<CreatorPayout>[]>(
    () => [
      {
        id: 'creator',
        header: t.col.creator,
        cell: ({ row }) => {
          const p = row.original;
          return creator ? (
            <span className="whitespace-nowrap font-semibold">{p.sellerName}</span>
          ) : (
            <button
              type="button"
              className="whitespace-nowrap text-left font-semibold text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
              aria-label={t.openStatement(p.sellerName)}
              data-part="open-statement"
              onClick={() => {
                setMessage(null);
                setFlagging(null);
                setCreator({ id: p.sellerTenantId, name: p.sellerName });
              }}
            >
              {p.sellerName}
            </button>
          );
        },
      },
      {
        id: 'state',
        header: t.col.state,
        cell: ({ row }) => (
          <span className="flex flex-col items-start gap-0.5">
            <Badge tone={STATE_TONE[row.original.state]} data-part="state">
              {t.states[row.original.state]}
            </Badge>
            {row.original.settledOn ? <span className="whitespace-nowrap text-meta tabular-nums text-muted-foreground">{row.original.settledOn}</span> : null}
          </span>
        ),
      },
      { id: 'orders', header: t.col.orders, cell: ({ row }) => <span className="tabular-nums">{row.original.orderCount}</span> },
      { id: 'sales', header: t.col.sales, cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{rupees(row.original.salesPaise)}</span> },
      {
        id: 'commission',
        header: t.col.commission,
        cell: ({ row }) => <span className="whitespace-nowrap tabular-nums text-muted-foreground">{rupees(row.original.commissionPaise + row.original.commissionTaxPaise)}</span>,
      },
      { id: 'refunds', header: t.col.refunds, cell: ({ row }) => <span className="whitespace-nowrap tabular-nums text-muted-foreground">{rupees(row.original.refundsPaise)}</span> },
      { id: 'net', header: t.col.net, cell: ({ row }) => <span className="whitespace-nowrap font-semibold tabular-nums">{rupees(row.original.netPaise)}</span> },
      {
        id: 'settled',
        header: t.col.settled,
        cell: ({ row }) => {
          const p = row.original;
          if (p.settledPaise == null) return <span className="text-muted-foreground">-</span>;
          const short = p.netPaise - p.settledPaise;
          return (
            <span className="flex flex-col items-start gap-0.5">
              <span className="whitespace-nowrap tabular-nums">{rupees(p.settledPaise)}</span>
              {short > 0 ? (
                <Badge tone="highRisk" data-part="short">
                  {t.short(rupees(short))}
                </Badge>
              ) : null}
              {p.settlementRef ? <span className="text-meta text-muted-foreground">{t.ref(p.settlementRef)}</span> : null}
            </span>
          );
        },
      },
      {
        id: 'follow',
        header: t.col.follow,
        cell: ({ row }) => {
          const p = row.original;
          return p.flaggedAt ? (
            <span className="flex flex-col items-start gap-0.5" data-part="flagged">
              <Badge tone="pending">
                <Flag className="size-3.5" aria-hidden="true" /> {t.flagged(p.flaggedBy ?? '', day(p.flaggedAt))}
              </Badge>
              {p.flagNote ? <span className="max-w-[16rem] text-meta text-muted-foreground">{p.flagNote}</span> : null}
            </span>
          ) : (
            <Button
              size="sm"
              variant={needsFollowUp(p) ? 'destructive' : 'secondary'}
              data-part="flag"
              onClick={() => {
                setMessage(null);
                setFlagging(p);
              }}
            >
              <Flag className="size-4" aria-hidden="true" /> {t.flag}
            </Button>
          );
        },
      },
    ],
    [t, creator],
  );

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: t.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? t.offline : t.failed, wrote: 'nothing', traceId: `payouts-${failure}`, onRetry: () => load(tab, creator) }
        : lines === null
          ? { kind: 'loading' }
          : lines.length === 0
            ? tab !== 'all'
              ? { kind: 'empty', what: t.emptyWhat[tab], action: t.emptyAction.filtered, onAction: () => setTab('all') }
              : creator
                ? { kind: 'empty', what: t.emptyWhat[tab], action: t.statementBack, onAction: () => setCreator(null) }
                : { kind: 'empty', what: t.emptyWhat[tab], action: t.emptyAction.all, onAction: () => load(tab, creator) }
            : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-screen="creator-payouts">
      <header className="flex flex-col gap-1">
        <h1 className="ais-type-page-title m-0">{t.title}</h1>
        <p className="ais-type-body m-0 max-w-3xl text-muted-foreground">{t.lead}</p>
      </header>

      {creator ? (
        <Card pad="default" className="flex flex-wrap items-center justify-between gap-2" data-part="statement">
          <span className="flex flex-col gap-0.5">
            <CardTitle>{t.statement(creator.name)}</CardTitle>
            <span className="text-meta text-muted-foreground">{t.statementLead}</span>
          </span>
          <Button
            variant="secondary"
            size="sm"
            data-part="statement-back"
            onClick={() => {
              setMessage(null);
              setFlagging(null);
              setCreator(null);
            }}
          >
            <ArrowLeft className="size-4" aria-hidden="true" /> {t.statementBack}
          </Button>
        </Card>
      ) : null}

      {failure === 403 ? null : (
        <StatRow>
          <StatCard
            label={t.stats.attention}
            value={totals ? String(totals.attention) : null}
            icon={<AlertTriangle />}
            tint="rose"
            {...(totals ? { note: t.statsNote.attention(totals.attentionFlagged) } : {})}
          />
          <StatCard
            label={t.stats.pending}
            value={totals ? rupees(totals.pendingNet) : null}
            icon={<Hourglass />}
            tint="amber"
            {...(totals ? { note: t.statsNote.pending(totals.pendingCount) } : {})}
          />
          <StatCard
            label={t.stats.settled}
            value={totals ? rupees(totals.settledNet) : null}
            icon={<BadgeIndianRupee />}
            tint="green"
            {...(totals ? { note: t.statsNote.settled(totals.settledCount) } : {})}
          />
          <StatCard label={t.stats.flagged} value={totals ? String(totals.flagged) : null} icon={<Flag />} tint="purple" />
        </StatRow>
      )}

      <div role="tablist" aria-label={t.filterLabel} className="flex flex-wrap gap-2" hidden={failure === 403}>
        {TABS.map((x) => (
          <Button
            key={x}
            role="tab"
            aria-selected={tab === x}
            variant={tab === x ? 'default' : 'secondary'}
            size="sm"
            data-tab={x}
            onClick={() => {
              setMessage(null);
              setFlagging(null);
              setTab(x);
            }}
          >
            {t.tabs[x]}
          </Button>
        ))}
      </div>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="payouts-message">
          {message}
        </p>
      ) : null}

      <AnimatePresence initial={false}>
        {flagging ? (
          <motion.div
            key={flagging.id}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <FlagForm
              line={flagging}
              source={source}
              t={t}
              onCancel={() => setFlagging(null)}
              onDone={(said) => {
                setFlagging(null);
                setMessage(said);
                load(tab, creator);
              }}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>

      <Screen
        status={status}
        skeleton={
          <Card pad="default" className="flex flex-col gap-3" aria-hidden="true">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} width="100%" height={22} />
            ))}
          </Card>
        }
      >
        <DataTable
          label={creator ? t.statement(creator.name) : t.title}
          columns={columns}
          data={lines ?? []}
          rowTone={(p) => (needsFollowUp(p) ? 'attention' : undefined)}
        />
      </Screen>
    </div>
  );
}

const STATE_TONE: Record<PayoutState, 'pending' | 'paid' | 'highRisk'> = {
  pending: 'pending',
  settled: 'paid',
  failed: 'highRisk',
  reversed: 'highRisk',
};

function FlagForm({
  line,
  source,
  t,
  onCancel,
  onDone,
}: {
  line: CreatorPayout;
  source: PayoutsSource;
  t: CreatorPayoutsStrings;
  onCancel: () => void;
  onDone: (said: string) => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const submit = async () => {
    const text = note.trim();
    if (text.length < FLAG_MIN) return setRefused(t.noteShort);
    if (isOffline()) return setRefused(t.offlineAction);
    setBusy(true);
    setRefused(null);
    try {
      await source.flag(line.id, text);
      onDone(t.done);
    } catch (error) {
      if (error instanceof PayoutsError && error.status === 409) onDone(t.stale);
      else if (error instanceof PayoutsError && error.status === 0) setRefused(t.offlineAction);
      else if (error instanceof PayoutsError && error.status === 400) setRefused(t.noteShort);
      else setRefused(t.flagFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-2 rounded-section border border-border bg-card p-4" data-form="flag">
      <h2 className="ais-type-section-label m-0">{t.flagTitle(line.sellerName)}</h2>
      <p className="m-0 text-meta text-muted-foreground">
        {t.states[line.state]} · {rupees(line.netPaise)} · {t.flagLead}
      </p>
      <Label htmlFor={`flag-${line.id}`}>{t.noteLabel}</Label>
      <Textarea
        id={`flag-${line.id}`}
        rows={2}
        value={note}
        maxLength={500}
        required
        aria-invalid={refused ? true : undefined}
        data-field="note"
        onChange={(e) => setNote(e.target.value)}
      />
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {t.cancel}
        </Button>
        <Button size="sm" disabled={busy} data-part="confirm" onClick={() => void submit()}>
          {busy ? t.flagging : t.confirmFlag}
        </Button>
      </span>
    </section>
  );
}
