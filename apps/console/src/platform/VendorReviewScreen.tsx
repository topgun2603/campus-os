import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Landmark, PlayCircle, RotateCcw, ShieldBan, Undo2, X } from 'lucide-react';
import type { ApiClient, components } from '@ai-school/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Field,
  FilterPills,
  Hint,
  Input,
  SearchBox,
  Skeleton,
  StatCard,
  StatRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  usePaged,
  type Column,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { VendorReviewStrings } from '../i18n/vendor-review.strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';

/**
 * Our side of a seller's onboarding (S4-MKT-04): the KYC queue and the bank-change queue,
 * behind `marketplace_vendors`. Who may do what is the API's to say, and it refuses a
 * person who approves their own entry, in words that are shown here as they are.
 * Beside them, paid pick-ups nobody collected, for a person to refund (S4-MKT-22).
 */
type Vendor = components['schemas']['Vendor'];
type VendorDetail = components['schemas']['VendorDetail'];
type BankChange = components['schemas']['BankChange'];
type UncollectedOrder = components['schemas']['UncollectedOrder'];
type KycState = Vendor['kycState'];
type BankState = BankChange['state'];

export class VendorReviewError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `vendor review ${status}`);
  }
}

export interface VendorReviewSource {
  vendors(): Promise<Vendor[]>;
  vendor(id: string): Promise<VendorDetail>;
  decide(id: string, to: 'under_review' | 'approved' | 'rejected' | 'suspended', reason?: string): Promise<VendorDetail>;
  reopen(id: string, reason: string): Promise<VendorDetail>;
  setLinkedAccount(id: string, routeAccountId: string): Promise<VendorDetail>;
  bankChanges(state: BankState): Promise<BankChange[]>;
  recordAccount(vendorId: string, changeId: string, routeAccountId: string): Promise<BankChange>;
  approveChange(vendorId: string, changeId: string): Promise<BankChange>;
  rejectChange(vendorId: string, changeId: string, reason: string): Promise<BankChange>;
  uncollected(): Promise<UncollectedOrder[]>;
  refundUncollected(tenantId: string, orderId: string, note: string): Promise<void>;
}

async function call<T>(run: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new VendorReviewError(0);
  }
  if (!result.response.ok || result.data === undefined) {
    const m = (result.error as { message?: unknown } | undefined)?.message;
    throw new VendorReviewError(result.response.status, typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined);
  }
  return result.data;
}

/** The same, for a call that answers with nothing. */
async function callDone(run: () => Promise<{ error?: unknown; response: Response }>): Promise<void> {
  let result;
  try {
    result = await run();
  } catch {
    throw new VendorReviewError(0);
  }
  if (!result.response.ok) {
    const m = (result.error as { message?: unknown } | undefined)?.message;
    throw new VendorReviewError(result.response.status, typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined);
  }
}

export function apiVendorReviewSource(client: ApiClient): VendorReviewSource {
  return {
    vendors: () => call(() => client.GET('/v1/platform/vendors')),
    vendor: (id) => call(() => client.GET('/v1/platform/vendors/{id}', { params: { path: { id } } })),
    decide: (id, to, reason) => call(() => client.POST('/v1/platform/vendors/{id}/kyc/decision', { params: { path: { id } }, body: { to, ...(reason ? { reason } : {}) } })),
    reopen: (id, reason) => call(() => client.POST('/v1/platform/vendors/{id}/kyc/request', { params: { path: { id } }, body: { to: 'draft', reason } })),
    setLinkedAccount: (id, routeAccountId) => call(() => client.PATCH('/v1/platform/vendors/{id}', { params: { path: { id } }, body: { routeAccountId } })),
    bankChanges: (state) => call(() => client.GET('/v1/platform/vendor-bank-changes', { params: { query: { state } } })),
    recordAccount: (vendorId, changeId, routeAccountId) => call(() => client.POST('/v1/platform/vendors/{id}/bank-changes/{changeId}/linked-account', { params: { path: { id: vendorId, changeId } }, body: { routeAccountId } })),
    approveChange: (vendorId, changeId) => call(() => client.POST('/v1/platform/vendors/{id}/bank-changes/{changeId}/approve', { params: { path: { id: vendorId, changeId } } })),
    rejectChange: (vendorId, changeId, reason) => call(() => client.POST('/v1/platform/vendors/{id}/bank-changes/{changeId}/reject', { params: { path: { id: vendorId, changeId } }, body: { reason } })),
    uncollected: () => call(() => client.GET('/v1/platform/market/uncollected-orders')),
    refundUncollected: (tenantId, orderId, note) => callDone(() => client.POST('/v1/platform/market/uncollected-orders/{tenantId}/{orderId}/refund', { params: { path: { tenantId, orderId } }, body: { note } })),
  };
}

const ROUTE_ACCOUNT = /^acc_[A-Za-z0-9]{6,32}$/;
const dayName = (iso: string): string => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const named = (template: string, name: string): string => template.replace('{name}', name);
const rupees = (paise: number): string => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

type Tone = 'paid' | 'pending' | 'highRisk' | 'read';
const KYC_TONE: Record<KycState, Tone> = { approved: 'paid', submitted: 'pending', under_review: 'pending', draft: 'read', rejected: 'highRisk', suspended: 'highRisk' };
const BANK_TONE: Record<BankState, Tone> = { pending: 'pending', approved: 'paid', rejected: 'highRisk', withdrawn: 'read', replaced: 'read', expired: 'read' };
const REFUND_TONE: Record<UncollectedOrder['refund'], Tone> = { due: 'pending', processing: 'read', failed: 'highRisk' };

function refusal(error: unknown, t: VendorReviewStrings): string {
  if (error instanceof VendorReviewError) {
    if (error.status === 0) return t.offline;
    if (error.said) return error.said;
  }
  return t.failed;
}

type Tab = 'kyc' | 'bank' | 'uncollected';

export function VendorReviewScreen({ source }: { source: VendorReviewSource }) {
  const t = useStrings().vendorReview;
  const { user } = useTenant();
  const [tab, setTab] = useState<Tab>('kyc');
  const [vendors, setVendors] = useState<Vendor[] | null>(null);
  const [pending, setPending] = useState<BankChange[] | null>(null);
  const [uncollected, setUncollected] = useState<UncollectedOrder[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    Promise.all([source.vendors(), source.bankChanges('pending'), source.uncollected()]).then(
      ([v, b, u]) => {
        if (mine !== token.current) return;
        setVendors(v);
        setPending(b);
        setUncollected(u);
      },
      (error: unknown) => mine === token.current && setFailure(error instanceof VendorReviewError ? error.status : 0),
    );
  }, [source]);
  useEffect(load, [load]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: t.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? t.loadOffline : t.loadFailed, wrote: 'nothing', traceId: `vendor-review-${failure}`, onRetry: load }
        : vendors === null || pending === null || uncollected === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  const count = (state: KycState) => vendors?.filter((v) => v.kycState === state).length ?? 0;
  const changed = (said: string) => {
    setMessage(said);
    load();
  };

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-view="vendor-review">
      <header>
        <h1 className="m-0 text-page-title font-bold tracking-page-title">{t.title}</h1>
        <p className="m-0 mt-1 text-body text-muted-foreground">{t.subtitle}</p>
      </header>
      <StatRow>
        <StatCard label={t.stats.toPick} value={vendors ? String(count('submitted')) : null} icon={<Clock />} tint="amber" note={t.stats.toPickNote} />
        <StatCard label={t.stats.inReview} value={vendors ? String(count('under_review')) : null} icon={<PlayCircle />} tint="blue" note={t.stats.inReviewNote} />
        <StatCard label={t.stats.bank} value={pending ? String(pending.length) : null} icon={<Landmark />} tint="rose" note={t.stats.bankNote} />
        <StatCard label={t.stats.uncollected} value={uncollected ? String(uncollected.length) : null} icon={<Undo2 />} tint="amber" note={t.stats.uncollectedNote} />
      </StatRow>
      {message ? (
        <p className="m-0 rounded-section border border-border bg-card px-4 py-3 text-body text-foreground" role="status" data-part="review-message">
          {message}
        </p>
      ) : null}
      <Tabs value={tab} onValueChange={(next) => setTab(next as Tab)}>
        <TabsList aria-label={t.title}>
          <TabsTrigger value="kyc">{t.tabs.kyc}</TabsTrigger>
          <TabsTrigger value="bank">{t.tabs.bank}</TabsTrigger>
          <TabsTrigger value="uncollected">{t.tabs.uncollected}</TabsTrigger>
        </TabsList>
        <TabsContent value="kyc">
          <Screen status={status} skeleton={<TableSkeleton />}>
            <KycTab vendors={vendors ?? []} source={source} onChanged={changed} />
          </Screen>
        </TabsContent>
        <TabsContent value="bank">
          <Screen status={status} skeleton={<TableSkeleton />}>
            <BankTab pending={pending ?? []} source={source} onChanged={changed} />
          </Screen>
        </TabsContent>
        <TabsContent value="uncollected">
          <Screen status={status} skeleton={<TableSkeleton />}>
            <UncollectedTab rows={uncollected ?? []} source={source} onChanged={changed} onStale={load} />
          </Screen>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function TableSkeleton() {
  return (
    <Card pad="default" className="flex flex-col gap-3" aria-hidden="true">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} width="100%" height={22} />
      ))}
    </Card>
  );
}

type KycFilter = 'waiting' | 'approved' | 'rejected' | 'suspended' | 'draft' | 'all';

function KycTab({ vendors, source, onChanged }: { vendors: Vendor[]; source: VendorReviewSource; onChanged: (said: string) => void }) {
  const t = useStrings().vendorReview;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<KycFilter>('waiting');
  const [open, setOpen] = useState<Vendor | null>(null);
  const matching = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return vendors
      .filter((v) => {
        const hay = `${v.displayName} ${v.legalName ?? ''} ${v.contactPhone ?? ''} ${v.contactEmail ?? ''} ${v.gstin ?? ''}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
        if (filter === 'waiting') return v.kycState === 'submitted' || v.kycState === 'under_review';
        return filter === 'all' || v.kycState === filter;
      })
      .sort((a, b) => (a.stateChangedAt ?? a.createdAt).localeCompare(b.stateChangedAt ?? b.createdAt));
  }, [vendors, q, filter]);
  const { shown, pager, reset } = usePaged(matching);

  const columns: Column<Vendor>[] = [
    {
      id: 'seller',
      header: t.col.seller,
      cell: ({ row }) => (
        <span className="flex flex-col">
          <span className="font-semibold">{row.original.displayName}</span>
          {row.original.legalName ? <span className="text-caption text-muted-foreground">{row.original.legalName}</span> : null}
        </span>
      ),
    },
    { id: 'gstin', header: t.col.gstin, cell: ({ row }) => <span className="tabular-nums">{row.original.gstin ?? '-'}</span> },
    { id: 'contact', header: t.col.contact, cell: ({ row }) => row.original.contactPhone ?? row.original.contactEmail ?? '-' },
    { id: 'since', header: t.col.since, cell: ({ row }) => dayName(row.original.stateChangedAt ?? row.original.createdAt) },
    { id: 'state', header: t.col.state, cell: ({ row }) => <Badge tone={KYC_TONE[row.original.kycState]}>{t.states[row.original.kycState]}</Badge> },
    {
      id: 'action',
      header: '',
      cell: ({ row }) => (
        <Button size="sm" variant="outline" onClick={() => setOpen(row.original)} data-action="review">
          {t.review}
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={(v) => { setQ(v); reset(); }} label={t.searchKyc} />
        <FilterPills
          label={t.show}
          value={filter}
          onChange={(v) => { setFilter(v); reset(); }}
          options={[
            { key: 'waiting', label: t.filter.waiting },
            { key: 'approved', label: t.filter.approved },
            { key: 'rejected', label: t.filter.rejected },
            { key: 'suspended', label: t.filter.suspended },
            { key: 'draft', label: t.filter.draft },
            { key: 'all', label: t.filter.all },
          ]}
        />
      </div>
      {matching.length === 0 ? (
        <Card pad="default">
          <p className="m-0 text-body text-muted-foreground" data-state="empty">{q ? t.noMatch : t.emptyKyc}</p>
        </Card>
      ) : (
        <DataTable label={t.tabs.kyc} columns={columns} data={shown} pager={pager} />
      )}
      {open ? (
        <KycDialog
          key={open.id}
          vendor={open}
          source={source}
          onClose={() => setOpen(null)}
          onMoved={(next, said) => {
            setOpen(next);
            onChanged(said);
          }}
        />
      ) : null}
    </div>
  );
}

type KycAsk = 'reject' | 'suspend' | 'reinstate' | 'reopen' | 'link';

function KycDialog({ vendor, source, onClose, onMoved }: { vendor: Vendor; source: VendorReviewSource; onClose: () => void; onMoved: (next: Vendor | null, said: string) => void }) {
  const t = useStrings().vendorReview;
  const [detail, setDetail] = useState<VendorDetail | null>(null);
  const [detailFailed, setDetailFailed] = useState(false);
  const [ask, setAsk] = useState<KycAsk | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    source.vendor(vendor.id).then(
      (d) => live && setDetail(d),
      () => live && setDetailFailed(true),
    );
    return () => {
      live = false;
    };
  }, [source, vendor.id, vendor.kycState, vendor.routeAccountId]);

  const v = detail ?? vendor;
  const name = v.displayName;
  const act = async (run: () => Promise<VendorDetail>, said: string, closes = true) => {
    setBusy(true);
    setProblem(null);
    try {
      const next = await run();
      setBusy(false);
      setAsk(null);
      setText('');
      setDetail(next);
      onMoved(closes ? null : next, said);
    } catch (error) {
      setProblem(refusal(error, t));
      setBusy(false);
    }
  };
  const confirm = () => {
    const value = text.trim();
    if (ask === 'link') {
      if (!ROUTE_ACCOUNT.test(value)) {
        setProblem(t.actions.accountInvalid);
        return;
      }
      void act(() => source.setLinkedAccount(v.id, value), named(t.said.recorded, name), false);
    } else if (ask === 'reject') void act(() => source.decide(v.id, 'rejected', value), named(t.said.rejected, name));
    else if (ask === 'suspend') void act(() => source.decide(v.id, 'suspended', value), named(t.said.suspended, name));
    else if (ask === 'reinstate') void act(() => source.decide(v.id, 'approved', value), named(t.said.reinstated, name));
    else if (ask === 'reopen') void act(() => source.reopen(v.id, value), named(t.said.reopened, name));
  };
  const begin = (next: KycAsk) => {
    setAsk(next);
    setText('');
    setProblem(null);
  };
  const askLabel: Record<KycAsk, string> = { reject: t.actions.reject, suspend: t.actions.suspend, reinstate: t.actions.reinstate, reopen: t.actions.reopen, link: t.actions.record };

  const rows: [string, string | null][] = [
    [t.detail.legalName, v.legalName],
    [t.col.gstin, v.gstin],
    [t.detail.pan, v.pan],
    [t.detail.categories, v.categories.length ? v.categories.join(', ') : null],
    [t.detail.phone, v.contactPhone],
    [t.detail.email, v.contactEmail],
  ];
  const bank: [string, string | null][] = [
    [t.detail.holder, v.bankAccountHolder],
    [t.detail.ifsc, v.bankIfsc],
    [t.detail.last4, v.bankAccountLast4 ? `•••• ${v.bankAccountLast4}` : null],
    [t.detail.route, v.routeAccountId],
  ];
  const missing = v.missingForApproval;

  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
        </DialogHeader>
        <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto" data-part="kyc-dialog">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={KYC_TONE[v.kycState]}>{t.states[v.kycState]}</Badge>
            <span className="text-caption text-muted-foreground">
              {t.detail.enteredBy}: {v.kycEnteredByLabel ?? t.detail.selfSignup}
            </span>
          </div>
          {v.stateReason ? <p className="m-0 rounded-section bg-muted px-3 py-2 text-body">{v.stateReason}</p> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Facts title={t.detail.business} rows={rows} empty={t.notYet} />
            <Facts title={t.detail.bank} rows={bank} empty={t.notYet} />
          </div>
          {v.kycState === 'under_review' && missing.length > 0 ? (
            <p className="m-0 rounded-section border border-border bg-card px-3 py-2 text-body" data-part="missing">
              <span className="font-semibold">{t.detail.missing}: </span>
              {missing.map((m) => t.missing[m] ?? m).join(', ')}
            </p>
          ) : null}
          <section aria-label={t.detail.history}>
            <h3 className="m-0 mb-2 text-body font-semibold">{t.detail.history}</h3>
            {detail ? (
              <ol className="m-0 flex list-none flex-col gap-1.5 p-0" data-part="kyc-history">
                {detail.history.map((e) => (
                  <li key={`${e.at}-${e.to}`} className="text-caption text-muted-foreground">
                    <span className="font-medium text-foreground">{t.states[e.to]}</span> · {dayName(e.at)} · {t.by} {e.byLabel}
                    {e.reason ? ` · ${e.reason}` : ''}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="m-0 text-caption text-muted-foreground">{detailFailed ? t.detail.loadFailed : t.detail.loading}</p>
            )}
          </section>
          {ask ? (
            <div className="flex flex-col gap-2 rounded-section border border-border p-3" data-part="kyc-ask">
              {ask === 'link' ? (
                <Field label={t.actions.accountLabel}>
                  <Input id="kyc-route-account" value={text} maxLength={36} onChange={(e) => setText(e.target.value)} placeholder="acc_" />
                  <Hint>{t.actions.accountHint}</Hint>
                </Field>
              ) : (
                <Field label={t.actions.reason}>
                  <Textarea id="kyc-reason" value={text} maxLength={500} rows={3} onChange={(e) => setText(e.target.value)} />
                  <Hint>{t.actions.reasonHints[ask]}</Hint>
                </Field>
              )}
            </div>
          ) : null}
          {problem ? <p role="alert" className="m-0 text-body text-destructive">{problem}</p> : null}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {ask ? (
            <>
              <Button variant="ghost" onClick={() => { setAsk(null); setProblem(null); }} disabled={busy}>{t.actions.back}</Button>
              <Button onClick={confirm} disabled={busy || !text.trim()} data-action="confirm-ask">{askLabel[ask]}</Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose}>{t.detail.close}</Button>
              {v.kycState === 'submitted' ? (
                <Button onClick={() => void act(() => source.decide(v.id, 'under_review'), named(t.said.picked, name), false)} disabled={busy} data-action="pick-up">
                  <PlayCircle aria-hidden="true" /> {t.actions.pickUp}
                </Button>
              ) : null}
              {v.kycState === 'under_review' ? (
                <>
                  <Button variant="outline" onClick={() => begin('link')} data-action="record-account">{t.actions.record}</Button>
                  <Button variant="outline" onClick={() => begin('reject')} data-action="reject"><X aria-hidden="true" /> {t.actions.reject}</Button>
                  <Button onClick={() => void act(() => source.decide(v.id, 'approved'), named(t.said.approved, name))} disabled={busy || missing.length > 0} data-action="approve">
                    <Check aria-hidden="true" /> {t.actions.approve}
                  </Button>
                </>
              ) : null}
              {v.kycState === 'approved' ? (
                <Button variant="outline" onClick={() => begin('suspend')} data-action="suspend"><ShieldBan aria-hidden="true" /> {t.actions.suspend}</Button>
              ) : null}
              {v.kycState === 'suspended' ? (
                <Button onClick={() => begin('reinstate')} data-action="reinstate"><Check aria-hidden="true" /> {t.actions.reinstate}</Button>
              ) : null}
              {v.kycState === 'rejected' || v.kycState === 'suspended' ? (
                <Button variant="outline" onClick={() => begin('reopen')} data-action="reopen"><RotateCcw aria-hidden="true" /> {t.actions.reopen}</Button>
              ) : null}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Facts({ title, rows, empty }: { title: string; rows: [string, string | null][]; empty: string }) {
  return (
    <section aria-label={title} className="rounded-section border border-border p-3">
      <h3 className="m-0 mb-2 text-body font-semibold">{title}</h3>
      <dl className="m-0 flex flex-col gap-1.5">
        {rows.map(([k, value]) => (
          <div key={k} className="flex justify-between gap-3 text-caption">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className={value ? 'm-0 break-words text-right font-medium' : 'm-0 text-right text-muted-foreground'}>{value ?? empty}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

type BankFilter = 'pending' | 'approved' | 'rejected' | 'expired';

function BankTab({ pending, source, onChanged }: { pending: BankChange[]; source: VendorReviewSource; onChanged: (said: string) => void }) {
  const t = useStrings().vendorReview;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<BankFilter>('pending');
  const [others, setOthers] = useState<BankChange[] | null>(null);
  const [otherFailed, setOtherFailed] = useState(false);
  const [open, setOpen] = useState<BankChange | null>(null);

  useEffect(() => {
    if (filter === 'pending') return;
    let live = true;
    setOthers(null);
    setOtherFailed(false);
    source.bankChanges(filter).then(
      (rows) => live && setOthers(rows),
      () => live && setOtherFailed(true),
    );
    return () => {
      live = false;
    };
  }, [filter, source]);

  const rows = filter === 'pending' ? pending : others;
  const matching = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (rows ?? []).filter((c) => words.every((w) => `${c.vendorName} ${c.bankAccountHolder} ${c.bankIfsc}`.toLowerCase().includes(w)));
  }, [rows, q]);
  const { shown, pager, reset } = usePaged(matching);

  const columns: Column<BankChange>[] = [
    { id: 'seller', header: t.col.seller, cell: ({ row }) => <span className="font-semibold">{row.original.vendorName}</span> },
    {
      id: 'account',
      header: t.col.account,
      cell: ({ row }) => (
        <span className="flex flex-col">
          <span>{row.original.bankAccountHolder}</span>
          <span className="text-caption tabular-nums text-muted-foreground">{row.original.bankIfsc} · •••• {row.original.bankAccountLast4}</span>
        </span>
      ),
    },
    { id: 'proposed', header: t.col.proposed, cell: ({ row }) => `${dayName(row.original.proposedAt)} · ${row.original.proposedByLabel}` },
    { id: 'linked', header: t.col.linked, cell: ({ row }) => <span className="tabular-nums">{row.original.routeAccountId ?? t.notYet}</span> },
    { id: 'state', header: t.col.state, cell: ({ row }) => <Badge tone={BANK_TONE[row.original.state]}>{t.bankStates[row.original.state]}</Badge> },
    {
      id: 'action',
      header: '',
      cell: ({ row }) =>
        row.original.state === 'pending' ? (
          <Button size="sm" variant="outline" onClick={() => setOpen(row.original)} data-action="review-bank">
            {t.review}
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={(v) => { setQ(v); reset(); }} label={t.searchBank} />
        <FilterPills
          label={t.show}
          value={filter}
          onChange={(v) => { setFilter(v); reset(); }}
          options={[
            { key: 'pending', label: t.filter.pending },
            { key: 'approved', label: t.filter.approved },
            { key: 'rejected', label: t.filter.rejected },
            { key: 'expired', label: t.filter.expired },
          ]}
        />
      </div>
      {otherFailed && filter !== 'pending' ? (
        <Card pad="default">
          <p role="alert" className="m-0 text-body text-destructive">{isOffline() ? t.loadOffline : t.loadFailed}</p>
        </Card>
      ) : rows === null ? (
        <TableSkeleton />
      ) : matching.length === 0 ? (
        <Card pad="default">
          <p className="m-0 text-body text-muted-foreground" data-state="empty">{q ? t.noMatch : t.emptyBank}</p>
        </Card>
      ) : (
        <DataTable label={t.tabs.bank} columns={columns} data={shown} pager={pager} />
      )}
      {open ? (
        <BankDialog
          key={open.id}
          change={open}
          source={source}
          onClose={() => setOpen(null)}
          onMoved={(next, said) => {
            setOpen(next);
            onChanged(said);
          }}
        />
      ) : null}
    </div>
  );
}

function BankDialog({ change, source, onClose, onMoved }: { change: BankChange; source: VendorReviewSource; onClose: () => void; onMoved: (next: BankChange | null, said: string) => void }) {
  const t = useStrings().vendorReview;
  const [ask, setAsk] = useState<'link' | 'reject' | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = change.vendorName;

  const act = async (run: () => Promise<BankChange>, said: string, stays = false) => {
    setBusy(true);
    setProblem(null);
    try {
      const next = await run();
      setBusy(false);
      setAsk(null);
      setText('');
      onMoved(stays ? next : null, said);
    } catch (error) {
      setProblem(refusal(error, t));
      setBusy(false);
    }
  };
  const confirm = () => {
    const value = text.trim();
    if (ask === 'link') {
      if (!ROUTE_ACCOUNT.test(value)) {
        setProblem(t.actions.accountInvalid);
        return;
      }
      void act(() => source.recordAccount(change.vendorId, change.id, value), named(t.said.recorded, name), true);
    } else if (ask === 'reject') void act(() => source.rejectChange(change.vendorId, change.id, value), named(t.said.bankRejected, name));
  };

  const rows: [string, string | null][] = [
    [t.detail.holder, change.bankAccountHolder],
    [t.detail.ifsc, change.bankIfsc],
    [t.detail.last4, `•••• ${change.bankAccountLast4}`],
    [t.col.proposed, `${dayName(change.proposedAt)} · ${change.proposedByLabel}`],
    [t.col.expires, dayName(change.expiresAt)],
    [t.detail.route, change.routeAccountId],
    [t.bankDialog.recordedBy, change.routeRecordedByLabel],
  ];

  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{named(t.bankDialog.title, name)}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3" data-part="bank-dialog">
          <p className="m-0 text-body text-muted-foreground">{t.bankDialog.intro}</p>
          <Facts title={t.col.account} rows={rows} empty={t.notYet} />
          {ask === 'link' ? (
            <Field label={t.actions.accountLabel}>
              <Input id="bank-route-account" value={text} maxLength={36} onChange={(e) => setText(e.target.value)} placeholder="acc_" />
              <Hint>{t.actions.accountHint}</Hint>
            </Field>
          ) : null}
          {ask === 'reject' ? (
            <Field label={t.actions.reason}>
              <Textarea id="bank-reason" value={text} maxLength={500} rows={3} onChange={(e) => setText(e.target.value)} />
              <Hint>{t.actions.reasonHints.reject}</Hint>
            </Field>
          ) : null}
          {problem ? <p role="alert" className="m-0 text-body text-destructive">{problem}</p> : null}
          {!ask && !change.routeAccountId ? <p className="m-0 text-caption text-muted-foreground">{t.actions.recordFirst}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            {ask ? (
              <>
                <Button variant="ghost" onClick={() => { setAsk(null); setProblem(null); }} disabled={busy}>{t.actions.back}</Button>
                <Button onClick={confirm} disabled={busy || !text.trim()} data-action="confirm-ask">{ask === 'link' ? t.actions.record : t.actions.reject}</Button>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={onClose}>{t.detail.close}</Button>
                <Button variant="outline" onClick={() => { setAsk('reject'); setText(''); setProblem(null); }} data-action="reject-bank"><X aria-hidden="true" /> {t.actions.reject}</Button>
                {change.routeAccountId ? (
                  <Button onClick={() => void act(() => source.approveChange(change.vendorId, change.id), named(t.said.bankApproved, name))} disabled={busy} data-action="approve-bank">
                    <Check aria-hidden="true" /> {t.actions.approve}
                  </Button>
                ) : (
                  <Button onClick={() => { setAsk('link'); setText(''); setProblem(null); }} data-action="record-bank-account">{t.actions.record}</Button>
                )}
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function UncollectedTab({ rows, source, onChanged, onStale }: { rows: UncollectedOrder[]; source: VendorReviewSource; onChanged: (said: string) => void; onStale: () => void }) {
  const t = useStrings().vendorReview;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<UncollectedOrder | null>(null);
  const matching = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((o) => words.every((w) => `${o.number} ${o.sellerName} ${o.buyerName} ${o.buyerPhone}`.toLowerCase().includes(w)));
  }, [rows, q]);
  const { shown, pager, reset } = usePaged(matching);

  const columns: Column<UncollectedOrder>[] = [
    {
      id: 'order',
      header: t.col.order,
      cell: ({ row }) => (
        <span className="flex flex-col">
          <span className="font-semibold tabular-nums">{row.original.number}</span>
          <span className="text-caption text-muted-foreground">{row.original.sellerName}</span>
        </span>
      ),
    },
    {
      id: 'buyer',
      header: t.col.buyer,
      cell: ({ row }) => (
        <span className="flex flex-col">
          <span>{row.original.buyerName}</span>
          <span className="text-caption tabular-nums text-muted-foreground">{row.original.buyerPhone}</span>
        </span>
      ),
    },
    { id: 'amount', header: t.col.amount, cell: ({ row }) => <span className="tabular-nums">{rupees(row.original.amountPaise)}</span> },
    { id: 'ready', header: t.col.ready, cell: ({ row }) => dayName(row.original.readyAt) },
    { id: 'state', header: t.col.state, cell: ({ row }) => <Badge tone={REFUND_TONE[row.original.refund]}>{t.refundStates[row.original.refund]}</Badge> },
    {
      id: 'action',
      header: '',
      cell: ({ row }) =>
        row.original.refund === 'processing' ? null : (
          <Button size="sm" variant="outline" onClick={() => setOpen(row.original)} data-action="refund-order">
            {row.original.refund === 'failed' ? t.refund.tryAgain : t.refund.start}
          </Button>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={(v) => { setQ(v); reset(); }} label={t.searchUncollected} />
      </div>
      {matching.length === 0 ? (
        <Card pad="default">
          <p className="m-0 text-body text-muted-foreground" data-state="empty">{q ? t.noMatch : t.emptyUncollected}</p>
        </Card>
      ) : (
        <DataTable label={t.tabs.uncollected} columns={columns} data={shown} pager={pager} />
      )}
      {open ? (
        <RefundDialog
          key={open.id}
          order={open}
          source={source}
          onClose={() => setOpen(null)}
          onStale={onStale}
          onDone={(said) => {
            setOpen(null);
            onChanged(said);
          }}
        />
      ) : null}
    </div>
  );
}

function RefundDialog({ order, source, onClose, onStale, onDone }: { order: UncollectedOrder; source: VendorReviewSource; onClose: () => void; onStale: () => void; onDone: (said: string) => void }) {
  const t = useStrings().vendorReview;
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(order.refund === 'failed' ? order.lastError : null);
  const [stopped, setStopped] = useState(order.refund === 'failed');
  const confirm = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await source.refundUncollected(order.tenantId, order.id, note.trim());
      onDone(t.refund.said.replace('{amount}', rupees(order.amountPaise)).replace('{name}', order.buyerName));
    } catch (error) {
      setProblem(error instanceof VendorReviewError && error.status === 0 ? t.refund.offline : error instanceof VendorReviewError && error.said ? error.said : t.refund.failed);
      setBusy(false);
      setStopped(true);
      // It may have stopped part way, so the row behind this has changed.
      onStale();
    }
  };
  const rows: [string, string | null][] = [
    [t.col.order, order.number],
    [t.col.seller, order.sellerName],
    [t.col.buyer, `${order.buyerName} · ${order.buyerPhone}`],
    [t.col.ready, dayName(order.readyAt)],
    [t.col.amount, rupees(order.amountPaise)],
    [t.refund.startedBy, order.decidedByLabel],
  ];
  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.refund.title.replace('{amount}', rupees(order.amountPaise))}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3" data-part="refund-dialog">
          <p className="m-0 text-body text-muted-foreground">{t.refund.intro}</p>
          <Facts title={t.tabs.uncollected} rows={rows} empty={t.notYet} />
          <Field label={t.refund.note}>
            <Textarea id="refund-note" value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />
            <Hint>{t.refund.noteHint}</Hint>
          </Field>
          {problem ? <p role="alert" className="m-0 text-body text-destructive">{problem}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={busy}>{t.detail.close}</Button>
            <Button onClick={() => void confirm()} disabled={busy || !note.trim()} data-action="confirm-refund">
              <Undo2 aria-hidden="true" /> {stopped ? t.refund.tryAgain : t.refund.confirm}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
