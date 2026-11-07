import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Building2, CalendarClock, Layers, Sparkles, UserRound } from 'lucide-react';
import { DataTable, Screen, Skeleton, type Column, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CardTitle,
  Field,
  Input,
  Select,
  StatCard,
  StatRow,
  Textarea,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { ACCOUNT_SHAPE, CommissionError, MAX_GST_RATE_BP, MAX_RATE_BP, SCOPES } from './commission.source.js';
import type {
  CommissionOverview,
  CommissionPreview,
  CommissionProposal,
  CommissionRate,
  CommissionScope,
  CommissionSource,
  CommissionTargets,
  ProposeCommissionRate,
  SellerKind,
} from './commission.source.js';
import { DateTimeInput } from '../ui/index.js';

/**
 * The network commission (S2-PAY-16, ADR-0015), and every rule beyond the
 * default (S4-WEB-15, ADR-0020).
 *
 * What the platform takes from a network course sale. Each kind of seller has
 * a default - schools', and creators' at 30% to start - and a rule can be set
 * for one category, one creator or one course, for good or as a promotion with
 * an end. The most specific rule in force prices a sale: course, creator,
 * category, then the default; the latest started wins within a scope.
 *
 * Every rule is set by two operators: one proposes it from a later moment, a
 * different one approves it. Only orders opened from its start take it; a past
 * sale, its refund and its invoice keep the rate they were sold at (S4-PAY-02).
 *
 * The preview asks the API which rule would price a course at a moment, by the
 * checkout's own resolver (S4-API-39), so the precedence is never decided here.
 *
 * A 409 means somebody else decided the proposal first, or it lapsed: the
 * screen reloads rather than retrying, because a retry would decide something
 * the operator did not see.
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
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="commission">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.commission.title}</h1>
        <p className="cos-type-body m-0 max-w-[80ch] text-muted-foreground">{t.commission.lead}</p>
      </header>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="commission-message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-[var(--cos-space-base)]" aria-hidden="true" data-skeleton="commission">
            <div className="grid grid-cols-1 gap-[var(--cos-space-base)] sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Card key={i} pad="default" className="flex items-center gap-3">
                  <Skeleton width={48} height={48} />
                  <span className="flex flex-1 flex-col gap-2">
                    <Skeleton width="60%" height={14} />
                    <Skeleton width="40%" height={24} />
                  </span>
                </Card>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-[var(--cos-space-base)] lg:grid-cols-2">
              <Card pad="default" className="flex flex-col gap-2">
                <Skeleton width="40%" height={18} />
                <Skeleton width="100%" height={180} />
              </Card>
              <Card pad="default" className="flex flex-col gap-2">
                <Skeleton width="40%" height={18} />
                <Skeleton width="100%" height={180} />
              </Card>
            </div>
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton width="30%" height={18} />
              <Skeleton width="100%" height={160} />
            </Card>
          </div>
        }
      >
        {overview ? (
          <motion.div
            className="flex min-w-0 flex-col gap-[var(--cos-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <Headline overview={overview} t={t} />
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
            <div className="grid min-w-0 grid-cols-1 items-start gap-[var(--cos-space-base)] xl:grid-cols-2">
              <ProposeForm source={source} t={t} onDone={done} />
              <PreviewCard source={source} t={t} />
            </div>
            <Rules rates={overview.rates} t={t} />
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

/** Basis points as a percentage, two places: 1050 is "10.50%". */
export const pct = (bp: number): string => `${(bp / 100).toFixed(2)}%`;
const when = (iso: string): string => iso.slice(0, 16).replace('T', ' ');

/** Older payloads carry no kind or scope: those are the schools' default (S2-PAY-16). */
const kindOf = (r: { sellerKind?: SellerKind | undefined }): SellerKind => r.sellerKind ?? 'school';
const scopeOf = (r: { scope?: CommissionScope | undefined }): CommissionScope => r.scope ?? 'default';

/** What a rule prices, in words: "Creators · Course: Quadratics made easy". */
export function appliesTo(
  r: { sellerKind?: SellerKind | undefined; scope?: CommissionScope | undefined; scopeRef?: string | null | undefined; scopeName?: string | null | undefined },
  t: Strings,
): string {
  const kind = kindOf(r);
  const scope = scopeOf(r);
  if (scope === 'default') return t.commission.defaultName(kind);
  return `${t.commission.scopeShort[scope]}: ${r.scopeName ?? r.scopeRef ?? ''}`;
}

function Headline({ overview, t }: { overview: CommissionOverview; t: Strings }) {
  const live = overview.rates.filter((r) => r.status === 'in_force');
  const overrides = live.filter((r) => scopeOf(r) !== 'default').length;
  const promos = live.filter((r) => r.promoLabel || r.effectiveTo).length;
  const rate = (r: CommissionRate | null | undefined) => (r ? pct(r.rateBp) : t.commission.statNone);
  return (
    <div data-part="in-force">
      <StatRow>
        <StatCard
          label={t.commission.stats.schools}
          value={rate(overview.inForce)}
          icon={<Building2 />}
          tint="blue"
          note={overview.inForce ? t.commission.terms(pct(overview.inForce.gstRateBp), overview.inForce.platformAccountRef ?? t.commission.noAccount, when(overview.inForce.effectiveFrom)) : null}
        />
        <StatCard label={t.commission.stats.creators} value={rate(overview.creatorDefault)} icon={<UserRound />} tint="purple" />
        <StatCard label={t.commission.stats.overrides} value={String(overrides)} icon={<Layers />} tint="teal" />
        <StatCard label={t.commission.stats.promos} value={String(promos)} icon={<Sparkles />} tint="amber" />
      </StatRow>
    </div>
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
    <Card pad="default" className="flex flex-col gap-2 border-[var(--cos-pill-pending-bg)]" data-part="pending" data-proposal={proposal.id}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <span className="flex flex-col gap-1">
          <CardTitle>{t.commission.pendingTitle(pct(proposal.rateBp), when(proposal.effectiveFrom))}</CardTitle>
          <span className="flex flex-wrap items-center gap-1.5 text-meta text-muted-foreground">
            <Badge tone="read">{t.commission.kinds[kindOf(proposal)]}</Badge>
            <span>{appliesTo(proposal, t)}</span>
            {proposal.promoLabel ? <Badge tone="selected">{proposal.promoLabel}</Badge> : null}
            {proposal.effectiveTo ? <span className="tabular-nums">→ {when(proposal.effectiveTo)}</span> : null}
          </span>
        </span>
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

/** What the form holds, as typed. The rule's target is optional: left out, it is the schools' default. */
export interface ProposeDraft {
  ratePercent: string;
  gstPercent: string;
  account: string;
  /** A `datetime-local` value, in the operator's own time zone. */
  effectiveFrom: string;
  note: string;
  sellerKind?: SellerKind;
  scope?: CommissionScope;
  /** The entry id, seller tenant id or category slug the scope names. */
  scopeRef?: string;
  /** A `datetime-local` value, or empty: a promotion's end. */
  effectiveTo?: string;
  promoLabel?: string;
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
  const scope = draft.scope ?? 'default';
  const scopeRef = draft.scopeRef?.trim() ?? '';
  if (scope !== 'default' && !scopeRef) return { problem: 'target' };
  const from = new Date(draft.effectiveFrom);
  if (!draft.effectiveFrom || Number.isNaN(from.getTime()) || from.getTime() <= now) return { problem: 'start' };
  let to: Date | null = null;
  if (draft.effectiveTo?.trim()) {
    to = new Date(draft.effectiveTo);
    if (scope === 'default' || Number.isNaN(to.getTime()) || to.getTime() <= from.getTime()) return { problem: 'end' };
  }
  const note = draft.note.trim();
  if (note.length < 3) return { problem: 'note' };
  const promoLabel = draft.promoLabel?.trim() ?? '';
  return {
    body: {
      rateBp,
      gstRateBp,
      ...(account ? { platformAccountRef: account } : {}),
      effectiveFrom: from.toISOString(),
      note,
      sellerKind: draft.sellerKind ?? 'school',
      ...(scope !== 'default' ? { scope, scopeRef } : {}),
      ...(to ? { effectiveTo: to.toISOString() } : {}),
      ...(promoLabel ? { promoLabel } : {}),
    },
  };
}

const EMPTY: ProposeDraft = {
  ratePercent: '',
  gstPercent: '18',
  account: '',
  effectiveFrom: '',
  note: '',
  sellerKind: 'school',
  scope: 'default',
  scopeRef: '',
  effectiveTo: '',
  promoLabel: '',
};

/** A row of pill buttons, one chosen: the console's own segmented control. */
function Pills<T extends string>({
  label,
  value,
  options,
  onChange,
  part,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  part: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-meta font-semibold text-muted-foreground">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5" data-part={part}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            data-value={o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center rounded-pill border px-3 text-meta font-semibold',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              value === o.value
                ? 'border-transparent bg-[var(--cos-pill-selected-bg)] text-[var(--cos-pill-selected-ink)]'
                : 'border-border bg-card text-[var(--cos-color-text-secondary)] hover:text-foreground',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Courses, creators or categories to name, searched as the operator types. */
function useTargets(source: CommissionSource, kind: SellerKind | null, q: string, on: boolean) {
  const [targets, setTargets] = useState<CommissionTargets | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      setFailed(false);
      source
        .targets(kind, q)
        .then((data) => live && setTargets(data))
        .catch(() => live && setFailed(true));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [source, kind, q, on]);
  return { targets, failed };
}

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
  const [search, setSearch] = useState('');
  const set = (key: keyof ProposeDraft) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [key]: e.target.value }));
  const kind = draft.sellerKind ?? 'school';
  const scope = draft.scope ?? 'default';
  const { targets, failed } = useTargets(source, kind, search, scope !== 'default');

  const options =
    scope === 'category'
      ? (targets?.categories ?? []).map((c) => ({ value: c.slug, label: c.name }))
      : scope === 'creator'
        ? (targets?.creators ?? []).map((c) => ({ value: c.sellerTenantId, label: c.name }))
        : scope === 'course'
          ? (targets?.courses ?? []).filter((c) => c.sellerKind === kind).map((c) => ({ value: c.entryId, label: `${c.title} · ${c.sellerName}` }))
          : [];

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
      setSearch('');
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
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-form="propose">
      <CardTitle>{t.commission.proposeTitle}</CardTitle>
      <p className="m-0 text-meta text-muted-foreground">{t.commission.proposeLead}</p>
      <Pills
        label={t.commission.kindLabel}
        value={kind}
        part="kind"
        options={[
          { value: 'school', label: t.commission.kinds.school },
          { value: 'creator', label: t.commission.kinds.creator },
        ]}
        onChange={(v) => setDraft((d) => ({ ...d, sellerKind: v, scopeRef: '', scope: v === 'school' && d.scope === 'creator' ? 'default' : (d.scope ?? 'default') }))}
      />
      <Pills
        label={t.commission.scopeLabel}
        value={scope}
        part="scope"
        options={[...SCOPES]
          .reverse()
          .filter((s) => !(kind === 'school' && s === 'creator'))
          .map((s) => ({ value: s, label: t.commission.scopes[s] }))}
        onChange={(v) => setDraft((d) => ({ ...d, scope: v, scopeRef: '', ...(v === 'default' ? { effectiveTo: '', promoLabel: '' } : {}) }))}
      />
      {scope !== 'default' ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-part="target">
          {scope !== 'category' ? (
            <Field label={t.commission.targetSearch}>
              <Input type="search" value={search} data-field="target-search" onChange={(e) => setSearch(e.target.value)} />
            </Field>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <span className="text-meta font-semibold text-muted-foreground">{t.commission.targetLabel}</span>
            <Select
              label={t.commission.targetLabel}
              value={draft.scopeRef ?? ''}
              placeholder={failed ? t.commission.targetFailed : options.length ? t.commission.targetPick : t.commission.targetNone}
              options={options}
              onChange={(v) => setDraft((d) => ({ ...d, scopeRef: v }))}
              disabled={options.length === 0}
              className="[&>span]:truncate [&>span]:text-left"
            />
          </div>
        </div>
      ) : null}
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
          <DateTimeInput value={draft.effectiveFrom} data-field="start" onChange={(v) => set('effectiveFrom')({ target: { value: v } })} />
        </Field>
        {scope !== 'default' ? (
          <>
            <Field label={t.commission.endLabel} hint={t.commission.endHint}>
              <DateTimeInput value={draft.effectiveTo ?? ''} data-field="end" onChange={(v) => set('effectiveTo')({ target: { value: v } })} />
            </Field>
            <Field label={t.commission.promoLabel}>
              <Input value={draft.promoLabel ?? ''} maxLength={80} data-field="promo" onChange={set('promoLabel')} />
            </Field>
          </>
        ) : null}
      </div>
      <Field label={t.commission.noteLabel}>
        <Textarea rows={2} maxLength={500} value={draft.note} data-field="note" onChange={set('note')} />
      </Field>
      <p className="m-0 flex items-start gap-2 rounded-chip bg-muted p-2.5 text-meta text-muted-foreground" data-part="past-sales">
        <CalendarClock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {t.commission.pastSales}
      </p>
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

/** Which rule would price a course, and what each scope offers: the API's own answer. */
function PreviewCard({ source, t }: { source: CommissionSource; t: Strings }) {
  const [search, setSearch] = useState('');
  const [entryId, setEntryId] = useState('');
  const [at, setAt] = useState('');
  const [preview, setPreview] = useState<CommissionPreview | null>(null);
  const [failed, setFailed] = useState(false);
  const { targets } = useTargets(source, null, search, true);
  const courses = targets?.courses ?? [];

  useEffect(() => {
    if (!entryId) {
      setPreview(null);
      return undefined;
    }
    let live = true;
    setFailed(false);
    const moment = at ? new Date(at) : null;
    source
      .preview(entryId, moment && !Number.isNaN(moment.getTime()) ? moment.toISOString() : null)
      .then((p) => live && setPreview(p))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [source, entryId, at]);

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-part="preview">
      <CardTitle>{t.commission.previewTitle}</CardTitle>
      <p className="m-0 text-meta text-muted-foreground">{t.commission.previewLead}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t.commission.targetSearch}>
          <Input type="search" value={search} data-field="preview-search" onChange={(e) => setSearch(e.target.value)} />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-meta font-semibold text-muted-foreground">{t.commission.previewCourse}</span>
          <Select
            label={t.commission.previewCourse}
            value={entryId}
            placeholder={courses.length ? t.commission.targetPick : t.commission.targetNone}
            options={courses.map((c) => ({ value: c.entryId, label: c.title, hint: `${t.commission.kinds[c.sellerKind]} · ${c.sellerName}` }))}
            onChange={setEntryId}
            disabled={courses.length === 0}
            className="[&>span]:truncate [&>span]:text-left"
          />
        </div>
        <Field label={t.commission.previewAt} hint={t.commission.previewAtHint}>
          <DateTimeInput value={at} data-field="preview-at" onChange={(v) => setAt(v)} />
        </Field>
      </div>
      {failed ? (
        <p className="m-0 text-meta text-destructive" role="alert">
          {t.commission.previewFailed}
        </p>
      ) : !preview ? (
        <p className="m-0 rounded-chip border border-dashed border-border p-4 text-center text-meta text-muted-foreground">{t.commission.previewPick}</p>
      ) : (
        <PreviewResult preview={preview} t={t} />
      )}
    </Card>
  );
}

/** The answer: the rule that applies, then each scope with what it offers, the winner marked. */
export function PreviewResult({ preview, t }: { preview: CommissionPreview; t: Strings }) {
  return (
    <div className="flex flex-col gap-2" data-part="preview-result">
      {preview.applies ? (
        <div className="flex items-center justify-between gap-3 rounded-inner bg-[var(--cos-pill-selected-bg)] px-4 py-3 text-[var(--cos-pill-selected-ink)]">
          <span className="flex flex-col">
            <span className="text-meta font-semibold">{t.commission.previewWins}</span>
            <span className="text-body font-semibold">{appliesTo(preview.applies, t)}</span>
          </span>
          <span className="text-metric font-semibold tabular-nums" data-part="preview-rate">
            {pct(preview.applies.rateBp)}
          </span>
        </div>
      ) : (
        <p className="m-0 text-meta text-destructive" role="alert">
          {t.commission.previewNone}
        </p>
      )}
      <ol className="m-0 flex list-none flex-col gap-1 p-0">
        {preview.chain.map((step) => {
          const wins = preview.applies && step.rule?.id === preview.applies.id;
          return (
            <li
              key={step.scope}
              data-scope={step.scope}
              className={cn(
                'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-chip border px-3 py-2 text-meta',
                wins ? 'border-primary bg-card' : 'border-border bg-muted/40',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Badge tone={wins ? 'paid' : 'skipped'}>{t.commission.scopeShort[step.scope]}</Badge>
                <span className="truncate">{step.scope === 'default' ? t.commission.defaultName(preview.course.sellerKind) : (step.scopeName ?? '—')}</span>
              </span>
              <span className={cn('shrink-0 tabular-nums', wins ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
                {step.rule ? `${pct(step.rule.rateBp)}${step.rule.promoLabel ? ` · ${step.rule.promoLabel}` : ''}` : t.commission.previewNothing}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const TONE: Record<CommissionRate['status'], 'paid' | 'pending' | 'skipped'> = {
  in_force: 'paid',
  scheduled: 'pending',
  ended: 'skipped',
  past: 'skipped',
};

const STATUSES: readonly CommissionRate['status'][] = ['in_force', 'scheduled', 'ended', 'past'];

/**
 * Two windows of one rule's key that overlap, by id: a promotion set over
 * another of the same course, creator or category. Shown, not refused - the
 * latest started wins, but an operator should see they meant it.
 */
export function overlapping(rates: readonly CommissionRate[]): Set<string> {
  const out = new Set<string>();
  const end = (r: CommissionRate) => (r.effectiveTo ? Date.parse(r.effectiveTo) : Infinity);
  const windowed = rates.filter((r) => r.effectiveTo && scopeOf(r) !== 'default');
  for (const a of windowed) {
    for (const b of rates) {
      if (a.id === b.id || kindOf(a) !== kindOf(b) || scopeOf(a) !== scopeOf(b) || (a.scopeRef ?? null) !== (b.scopeRef ?? null)) continue;
      if (Date.parse(a.effectiveFrom) < end(b) && Date.parse(b.effectiveFrom) < end(a)) {
        out.add(a.id);
        if (b.effectiveTo) out.add(b.id);
      }
    }
  }
  return out;
}

const PAGE = 10;

function Rules({ rates, t }: { rates: CommissionRate[]; t: Strings }) {
  const [kind, setKind] = useState<'all' | SellerKind>('all');
  const [scope, setScope] = useState<'all' | CommissionScope>('all');
  const [status, setStatus] = useState<'all' | CommissionRate['status']>('all');
  const [page, setPage] = useState(1);
  const overlaps = useMemo(() => overlapping(rates), [rates]);
  const shown = rates.filter(
    (r) => (kind === 'all' || kindOf(r) === kind) && (scope === 'all' || scopeOf(r) === scope) && (status === 'all' || r.status === status),
  );
  useEffect(() => setPage(1), [kind, scope, status]);
  const pageRows = shown.slice((page - 1) * PAGE, page * PAGE);

  const columns = useMemo<Column<CommissionRate>[]>(
    () => [
      {
        id: 'applies',
        header: t.commission.colAppliesTo,
        cell: ({ row }) => {
          const r = row.original;
          return (
            <span className="flex min-w-[220px] flex-col gap-1 whitespace-normal">
              <span className="text-body font-semibold text-foreground">{appliesTo(r, t)}</span>
              <span className="flex flex-wrap items-center gap-1.5">
                <Badge tone="read">{t.commission.kinds[kindOf(r)]}</Badge>
                {r.promoLabel ? <Badge tone="selected">{r.promoLabel}</Badge> : null}
                {overlaps.has(r.id) ? (
                  <Badge tone="highRisk" data-part="overlap">
                    {t.commission.overlaps}
                  </Badge>
                ) : null}
              </span>
            </span>
          );
        },
      },
      { id: 'rate', header: t.commission.colRate, cell: ({ row }) => <span className="text-body font-semibold tabular-nums">{pct(row.original.rateBp)}</span> },
      { id: 'from', header: t.commission.colFrom, cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{when(row.original.effectiveFrom)}</span> },
      {
        id: 'until',
        header: t.commission.colUntil,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums text-muted-foreground">{row.original.effectiveTo ? when(row.original.effectiveTo) : t.commission.runsOn}</span>
        ),
      },
      {
        id: 'status',
        header: t.commission.colStatus,
        cell: ({ row }) => (
          <span data-rate={row.original.id}>
            <Badge tone={TONE[row.original.status]}>{t.commission.rateStatus[row.original.status]}</Badge>
          </span>
        ),
      },
      { id: 'decided', header: t.commission.colDecided, cell: ({ row }) => <span className="text-meta text-muted-foreground">{row.original.decidedBy}</span> },
    ],
    [t, overlaps],
  );

  return (
    <section className="flex min-w-0 flex-col gap-3" data-part="history">
      <h2 className="cos-type-section-label m-0">{t.commission.historyTitle}</h2>
      <Card pad="default" className="flex flex-wrap gap-x-6 gap-y-3">
        <Pills
          label={t.commission.kindLabel}
          value={kind}
          part="filter-kind"
          options={[
            { value: 'all', label: t.commission.filterAll },
            { value: 'school', label: t.commission.kinds.school },
            { value: 'creator', label: t.commission.kinds.creator },
          ]}
          onChange={setKind}
        />
        <Pills
          label={t.commission.filterScope}
          value={scope}
          part="filter-scope"
          options={[{ value: 'all' as const, label: t.commission.filterAll }, ...SCOPES.map((s) => ({ value: s, label: t.commission.scopeShort[s] }))]}
          onChange={setScope}
        />
        <Pills
          label={t.commission.filterStatus}
          value={status}
          part="filter-status"
          options={[{ value: 'all' as const, label: t.commission.filterAll }, ...STATUSES.map((s) => ({ value: s, label: t.commission.rateStatus[s] }))]}
          onChange={setStatus}
        />
      </Card>
      <DataTable
        label={t.commission.historyTitle}
        columns={columns}
        data={pageRows}
        rowTone={(r) => (r.status === 'in_force' ? 'live' : undefined)}
        pager={{ kind: 'pages', page, pageSize: PAGE, total: shown.length, onPage: setPage }}
      />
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
