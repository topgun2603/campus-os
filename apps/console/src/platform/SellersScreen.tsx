import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BadgeIndianRupee, EyeOff, Percent, Receipt, Store } from 'lucide-react';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CardTitle,
  DataTable,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Field,
  FilterPills,
  Input,
  MonthInput,
  SearchBox,
  Skeleton,
  StatCard,
  StatRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  usePaged,
  type Column,
} from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';

/**
 * The vendor super admin panel (S4-PLT-51, ADR-0032): who sells here, what each owes,
 * and the numbers they are charged and buyers pay. Behind `marketplace_vendors`, as the
 * API is: R reads, A decides. KYC decisions and bank changes are S4-MKT-04's queues.
 */
type Vendor = components['schemas']['Vendor'];
type Charge = components['schemas']['SellerChargeView'];
type Pricing = components['schemas']['SellerPricingView'];
type FeeTerms = components['schemas']['MarketFeeTerms'];
type FeeChange = components['schemas']['MarketFeeChange'];

export class SellersError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `sellers ${status}`);
  }
}

export interface SellersSource {
  vendors(): Promise<Vendor[]>;
  charges(): Promise<Charge[]>;
  raise(month: string): Promise<{ raised: number; alreadyRaised: number }>;
  markPaid(id: string, reference: string): Promise<Charge>;
  concede(vendorId: string, fromMonth: string, toMonth: string, reason: string): Promise<unknown>;
  pricing(): Promise<Pricing>;
  setPricing(body: components['schemas']['SellerPricingInput']): Promise<Pricing>;
  fee(): Promise<FeeTerms>;
  feeHistory(): Promise<FeeChange[]>;
  setFee(rateBp: number, reason: string, effectiveFrom?: string): Promise<FeeChange>;
}

async function call<T>(run: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new SellersError(0);
  }
  if (!result.response.ok || result.data === undefined) {
    const m = (result.error as { message?: unknown } | undefined)?.message;
    throw new SellersError(result.response.status, typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined);
  }
  return result.data;
}

export function apiSellersSource(client: ApiClient): SellersSource {
  return {
    vendors: () => call(() => client.GET('/v1/platform/vendors')),
    charges: () => call(() => client.GET('/v1/platform/seller-charges')),
    raise: (month) => call(() => client.POST('/v1/platform/seller-charges/raise', { body: { month } })) as unknown as Promise<{ raised: number; alreadyRaised: number }>,
    markPaid: (id, reference) => call(() => client.POST('/v1/platform/seller-charges/{id}/paid', { params: { path: { id } }, body: { reference } })),
    concede: (vendorId, fromMonth, toMonth, reason) => call(() => client.POST('/v1/platform/seller-charges/concessions', { body: { vendorId, fromMonth, toMonth, reason } })),
    pricing: () => call(() => client.GET('/v1/platform/seller-charges/pricing')),
    setPricing: (body) => call(() => client.POST('/v1/platform/seller-charges/pricing', { body })),
    fee: () => call(() => client.GET('/v1/market/fee')),
    feeHistory: () => call(() => client.GET('/v1/platform/market-fee')),
    setFee: (rateBp, reason, effectiveFrom) => call(() => client.POST('/v1/platform/market-fee', { body: { rateBp, reason, ...(effectiveFrom ? { effectiveFrom } : {}) } })),
  };
}

const rupees = (paise: number): string => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const percent = (bp: number): string => `${bp / 100}%`;
const monthName = (m: string): string => new Date(`${m}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayName = (d: string): string => new Date(d.length === 10 ? `${d}T00:00:00Z` : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: d.length === 10 ? 'UTC' : 'Asia/Kolkata' });
/** The month picker gives "2026-11"; the API takes the first of it. */
const firstOf = (m: string): string => (m.length === 7 ? `${m}-01` : m);

type Tone = 'paid' | 'pending' | 'highRisk' | 'read';
const KYC_TONE: Record<string, Tone> = { approved: 'paid', submitted: 'pending', under_review: 'pending', draft: 'read', rejected: 'highRisk', suspended: 'highRisk' };
const KYC_WORD: Record<string, string> = { approved: 'Approved', submitted: 'Submitted', under_review: 'In review', draft: 'KYC draft', rejected: 'Rejected', suspended: 'Suspended' };

function chargeWord(c: Charge): { tone: Tone; word: string } {
  if (c.state === 'paid') return { tone: 'paid', word: c.paidHow === 'online' ? 'Paid online' : 'Paid, recorded by hand' };
  if (c.state === 'nil') return { tone: 'read', word: 'Nothing to pay' };
  if (c.hidden) return { tone: 'highRisk', word: 'Overdue, shop hidden' };
  if (c.overdue) return { tone: 'highRisk', word: 'Overdue' };
  return { tone: 'pending', word: `Due ${dayName(c.dueOn)}` };
}

type Tab = 'sellers' | 'charges' | 'pricing';

export function SellersScreen({ source }: { source: SellersSource }) {
  const { user } = useTenant();
  const [tab, setTab] = useState<Tab>('sellers');
  const [vendors, setVendors] = useState<Vendor[] | null>(null);
  const [charges, setCharges] = useState<Charge[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    Promise.all([source.vendors(), source.charges()]).then(
      ([v, c]) => {
        if (mine !== token.current) return;
        setVendors(v);
        setCharges(c);
      },
      (error: unknown) => mine === token.current && setFailure(error instanceof SellersError ? error.status : 0),
    );
  }, [source]);
  useEffect(load, [load]);

  const owing = useMemo(() => (charges ?? []).filter((c) => c.state === 'due'), [charges]);
  const hidden = useMemo(() => new Set(owing.filter((c) => c.hidden).map((c) => c.vendorId)), [owing]);
  const owedPaise = owing.reduce((n, c) => n + c.totalPaise, 0);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: 'Marketplace sellers', roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? 'You are offline, so the sellers could not be loaded.' : 'The sellers could not be loaded.', wrote: 'nothing', traceId: `sellers-${failure}`, onRetry: load }
        : vendors === null || charges === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-view="sellers">
      <header>
        <h1 className="m-0 text-page-title font-bold tracking-page-title">Sellers and pricing</h1>
        <p className="m-0 mt-1 text-body text-muted-foreground">Who sells on the marketplace, what each owes, and the numbers sellers and buyers are charged.</p>
      </header>
      <StatRow>
        <StatCard label="Sellers" value={vendors ? String(vendors.length) : null} icon={<Store />} tint="blue" note="All, in any KYC state" />
        <StatCard label="Owed to us" value={charges ? rupees(owedPaise) : null} icon={<BadgeIndianRupee />} tint="amber" note={`${owing.length} unpaid ${owing.length === 1 ? 'charge' : 'charges'}`} />
        <StatCard label="Hidden from buyers" value={charges ? String(hidden.size) : null} icon={<EyeOff />} tint="rose" note="Unpaid a week past due" />
      </StatRow>
      {message ? (
        <p className="m-0 rounded-section border border-border bg-card px-4 py-3 text-body text-foreground" role="status" data-part="sellers-message">
          {message}
        </p>
      ) : null}
      <Tabs value={tab} onValueChange={(next) => setTab(next as Tab)}>
        <TabsList aria-label="Sellers and pricing">
          <TabsTrigger value="sellers">Sellers</TabsTrigger>
          <TabsTrigger value="charges">Charges</TabsTrigger>
          <TabsTrigger value="pricing">Pricing</TabsTrigger>
        </TabsList>
        <TabsContent value="sellers">
          <Screen status={status} skeleton={<TableSkeleton />}>
            <SellersTab vendors={vendors ?? []} charges={charges ?? []} hidden={hidden} source={source} onSaid={setMessage} />
          </Screen>
        </TabsContent>
        <TabsContent value="charges">
          <Screen status={status} skeleton={<TableSkeleton />}>
            <ChargesTab charges={charges ?? []} source={source} onSaid={setMessage} onChanged={load} />
          </Screen>
        </TabsContent>
        <TabsContent value="pricing">
          <PricingTab source={source} onSaid={setMessage} />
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

function SellersTab({ vendors, charges, hidden, source, onSaid }: { vendors: Vendor[]; charges: Charge[]; hidden: Set<string>; source: SellersSource; onSaid: (s: string) => void }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'approved' | 'waiting' | 'hidden'>('all');
  const [waiving, setWaiving] = useState<Vendor | null>(null);
  const matching = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return vendors.filter((v) => {
      const hay = `${v.displayName} ${v.legalName ?? ''} ${v.contactPhone ?? ''} ${v.gstin ?? ''}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
      if (filter === 'approved') return v.kycState === 'approved';
      if (filter === 'waiting') return v.kycState === 'submitted' || v.kycState === 'under_review';
      if (filter === 'hidden') return hidden.has(v.id);
      return true;
    });
  }, [vendors, q, filter, hidden]);
  const { shown, pager, reset } = usePaged(matching);
  const owed = (id: string) => charges.filter((c) => c.vendorId === id && c.state === 'due').reduce((n, c) => n + c.totalPaise, 0);

  const columns: Column<Vendor>[] = [
    { id: 'seller', header: 'Seller', cell: ({ row }) => <span className="font-semibold">{row.original.displayName}</span> },
    { id: 'kyc', header: 'KYC', cell: ({ row }) => <Badge tone={KYC_TONE[row.original.kycState] ?? 'read'}>{KYC_WORD[row.original.kycState] ?? row.original.kycState}</Badge> },
    { id: 'rate', header: 'Commission', cell: ({ row }) => <span className="tabular-nums">{percent(row.original.commissionRateBp)}</span> },
    {
      id: 'owes',
      header: 'Owes',
      cell: ({ row }) => {
        const n = owed(row.original.id);
        return n ? (
          <span className="flex items-center gap-2 tabular-nums">
            {rupees(n)} {hidden.has(row.original.id) ? <Badge tone="highRisk">Hidden</Badge> : null}
          </span>
        ) : (
          <span className="text-muted-foreground">Nothing</span>
        );
      },
    },
    {
      id: 'action',
      header: '',
      cell: ({ row }) => (
        <Button size="sm" variant="ghost" onClick={() => setWaiving(row.original)} data-action="waive">
          <Percent aria-hidden="true" /> Waive subscription
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={(v) => { setQ(v); reset(); }} label="Search sellers" />
        <FilterPills
          label="Show"
          value={filter}
          onChange={(v) => { setFilter(v); reset(); }}
          options={[
            { key: 'all', label: 'All' },
            { key: 'approved', label: 'Approved' },
            { key: 'waiting', label: 'Waiting on KYC' },
            { key: 'hidden', label: 'Hidden' },
          ]}
        />
      </div>
      {matching.length === 0 ? (
        <Card pad="default">
          <p className="m-0 text-body text-muted-foreground" data-state="empty">{vendors.length === 0 ? 'No sellers have signed up yet.' : 'No seller matches that.'}</p>
        </Card>
      ) : (
        <DataTable label="Sellers" columns={columns} data={shown} pager={pager} />
      )}
      {waiving ? <WaiveDialog vendor={waiving} source={source} onClose={() => setWaiving(null)} onSaid={onSaid} /> : null}
    </div>
  );
}

function WaiveDialog({ vendor, source, onClose, onSaid }: { vendor: Vendor; source: SellersSource; onClose: () => void; onSaid: (s: string) => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ready = from && to && reason.trim().length >= 3;
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await source.concede(vendor.id, firstOf(from), firstOf(to), reason.trim());
      onSaid(`${vendor.displayName}'s subscription is waived from ${monthName(firstOf(from))} to ${monthName(firstOf(to))}. Commission still applies above the line.`);
      onClose();
    } catch (error) {
      setProblem(error instanceof SellersError && error.status === 0 ? 'You are offline. Nothing was saved.' : error instanceof SellersError && error.said ? error.said : 'That did not save. Try again.');
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Waive {vendor.displayName}'s subscription</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <p className="m-0 text-body text-muted-foreground">For the months you choose, this seller pays no subscription. Commission above the line, and fees it collects in cash, still apply.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From month">
              <MonthInput value={from} onChange={setFrom} id="waive-from" />
            </Field>
            <Field label="To month">
              <MonthInput value={to} onChange={setTo} id="waive-to" />
            </Field>
          </div>
          <Field label="Why">
            <Input id="waive-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {problem ? <p role="alert" className="m-0 text-body text-destructive">{problem}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={busy}>Keep charging</Button>
            <Button onClick={() => void save()} disabled={busy || !ready} data-action="confirm-waive">Waive it</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ChargesTab({ charges, source, onSaid, onChanged }: { charges: Charge[]; source: SellersSource; onSaid: (s: string) => void; onChanged: () => void }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'due' | 'hidden' | 'paid'>('due');
  const [paying, setPaying] = useState<Charge | null>(null);
  const [month, setMonth] = useState('');
  const [raising, setRaising] = useState(false);
  const [raiseProblem, setRaiseProblem] = useState<string | null>(null);
  const matching = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return charges.filter((c) => {
      if (!words.every((w) => `${c.vendorName ?? ''} ${monthName(c.month)}`.toLowerCase().includes(w))) return false;
      if (filter === 'due') return c.state === 'due';
      if (filter === 'hidden') return c.hidden;
      if (filter === 'paid') return c.state === 'paid';
      return true;
    });
  }, [charges, q, filter]);
  const { shown, pager, reset } = usePaged(matching);

  const raise = async () => {
    setRaising(true);
    setRaiseProblem(null);
    try {
      const r = await source.raise(firstOf(month));
      onSaid(r.raised ? `${r.raised} ${r.raised === 1 ? 'charge' : 'charges'} raised for ${monthName(firstOf(month))}.` : `Every seller already had a charge for ${monthName(firstOf(month))}. Nothing changed.`);
      onChanged();
    } catch (error) {
      setRaiseProblem(error instanceof SellersError && error.said ? error.said : 'Those charges could not be raised. Nothing changed.');
    } finally {
      setRaising(false);
    }
  };

  const columns: Column<Charge>[] = [
    { id: 'seller', header: 'Seller', cell: ({ row }) => <span className="font-semibold">{row.original.vendorName}</span> },
    { id: 'month', header: 'Month', cell: ({ row }) => monthName(row.original.month) },
    { id: 'kind', header: 'For', cell: ({ row }) => (row.original.kind === 'commission' ? 'Commission' : row.original.kind === 'waived' ? 'Waived' : 'Subscription') },
    { id: 'sales', header: 'Sales', cell: ({ row }) => <span className="tabular-nums">{rupees(row.original.salesPaise)}</span> },
    { id: 'total', header: 'To pay', cell: ({ row }) => <span className="font-semibold tabular-nums">{rupees(row.original.totalPaise)}</span> },
    {
      id: 'state',
      header: 'Status',
      cell: ({ row }) => {
        const w = chargeWord(row.original);
        return (
          <span title={row.original.paidReference ?? undefined}>
            <Badge tone={w.tone}>{w.word}</Badge>
          </span>
        );
      },
    },
    {
      id: 'action',
      header: '',
      cell: ({ row }) =>
        row.original.state === 'due' ? (
          <Button size="sm" variant="ghost" onClick={() => setPaying(row.original)} data-action="record-payment">
            <Receipt aria-hidden="true" /> Record payment
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={(v) => { setQ(v); reset(); }} label="Search charges" />
        <FilterPills
          label="Show"
          value={filter}
          onChange={(v) => { setFilter(v); reset(); }}
          options={[
            { key: 'due', label: 'To pay' },
            { key: 'hidden', label: 'Shop hidden' },
            { key: 'paid', label: 'Paid' },
            { key: 'all', label: 'All' },
          ]}
        />
      </div>
      {matching.length === 0 ? (
        <Card pad="default">
          <p className="m-0 text-body text-muted-foreground" data-state="empty">{charges.length === 0 ? 'No charges yet. They are raised by themselves after each month closes.' : 'No charge matches that.'}</p>
        </Card>
      ) : (
        <DataTable label="Charges" columns={columns} data={shown} pager={pager} />
      )}
      <Card pad="default" className="flex flex-col gap-2">
        <CardTitle>Raise a month by hand</CardTitle>
        <p className="m-0 text-body text-muted-foreground">Charges are raised by themselves after each month closes. Raising one again changes nothing, so this is safe to use if it looks late.</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Month">
            <MonthInput value={month} onChange={setMonth} id="raise-month" />
          </Field>
          <Button variant="outline" onClick={() => void raise()} disabled={raising || !month} data-action="raise">Raise charges</Button>
        </div>
        {raiseProblem ? <p role="alert" className="m-0 text-body text-destructive">{raiseProblem}</p> : null}
      </Card>
      {paying ? <RecordDialog charge={paying} source={source} onClose={() => setPaying(null)} onDone={(c) => { onSaid(`Recorded: ${c.vendorName} paid ${rupees(c.totalPaise)}.`); setPaying(null); onChanged(); }} /> : null}
    </div>
  );
}

function RecordDialog({ charge, source, onClose, onDone }: { charge: Charge; source: SellersSource; onClose: () => void; onDone: (c: Charge) => void }) {
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      onDone({ ...(await source.markPaid(charge.id, reference.trim())), vendorName: charge.vendorName });
    } catch (error) {
      setProblem(error instanceof SellersError && error.status === 0 ? 'You are offline. Nothing was saved.' : error instanceof SellersError && error.status === 409 ? 'This charge has already been settled. Close this and refresh.' : 'That did not save. Try again.');
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record a payment</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <p className="m-0 text-body text-muted-foreground">
            {charge.vendorName} paid {rupees(charge.totalPaise)} for {monthName(charge.month)} some other way. {charge.hidden ? 'Recording it brings the shop back into search.' : ''}
          </p>
          <Field label="UPI or bank reference">
            <Input id="charge-reference" value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} />
          </Field>
          {problem ? <p role="alert" className="m-0 text-body text-destructive">{problem}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button onClick={() => void save()} disabled={busy || reference.trim().length < 3} data-action="confirm-record">Record it</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PricingTab({ source, onSaid }: { source: SellersSource; onSaid: (s: string) => void }) {
  const [pricing, setPricing] = useState<Pricing | null>(null);
  const [fee, setFee] = useState<FeeTerms | null>(null);
  const [history, setHistory] = useState<FeeChange[]>([]);
  const [failure, setFailure] = useState<number | null>(null);
  const load = useCallback(() => {
    setFailure(null);
    Promise.all([source.pricing(), source.fee(), source.feeHistory()]).then(
      ([p, f, h]) => {
        setPricing(p);
        setFee(f);
        setHistory(h);
      },
      (error: unknown) => setFailure(error instanceof SellersError ? error.status : 0),
    );
  }, [source]);
  useEffect(load, [load]);

  if (failure !== null) {
    return (
      <Card pad="default" className="flex flex-col items-start gap-3">
        <p className="m-0 text-body" role="alert">{failure === 403 ? 'Your role cannot see the pricing.' : failure === 0 ? 'You are offline, so the pricing could not be loaded.' : 'The pricing could not be loaded.'}</p>
        {failure === 403 ? null : <Button variant="outline" onClick={load}>Try again</Button>}
      </Card>
    );
  }
  if (!pricing || !fee) return <TableSkeleton />;

  return (
    <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-2">
      <SellerPricingCard pricing={pricing} source={source} onSaved={(p) => { setPricing(p); onSaid('Seller pricing changed. It applies to orders from now on, and to the month when it closes.'); }} />
      <FeeCard fee={fee} history={history} source={source} onSaved={() => { onSaid('The buyer’s platform fee has changed. Orders already placed keep what they were charged.'); load(); }} />
    </div>
  );
}

function SellerPricingCard({ pricing, source, onSaved }: { pricing: Pricing; source: SellersSource; onSaved: (p: Pricing) => void }) {
  const [subscription, setSubscription] = useState(String(pricing.subscriptionPaise / 100));
  const [threshold, setThreshold] = useState(String(pricing.thresholdPaise / 100));
  const [rate, setRate] = useState(String(pricing.defaultRateBp / 100));
  const [dueDays, setDueDays] = useState(String(pricing.dueDays));
  const [graceDays, setGraceDays] = useState(String(pricing.graceDays));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const body = {
    subscriptionPaise: Math.round(Number(subscription) * 100),
    thresholdPaise: Math.round(Number(threshold) * 100),
    defaultRateBp: Math.round(Number(rate) * 100),
    dueDays: Number(dueDays),
    graceDays: Number(graceDays),
  };
  const sane = Object.values(body).every((n) => Number.isInteger(n) && n >= 0) && body.defaultRateBp <= 5000 && body.dueDays <= 28 && body.graceDays <= 60;
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      onSaved(await source.setPricing({ ...body, reason: reason.trim() }));
      setReason('');
    } catch (error) {
      setProblem(error instanceof SellersError && error.status === 0 ? 'You are offline. Nothing was saved.' : error instanceof SellersError && error.status === 403 ? 'Your role can read these numbers, not change them.' : 'That did not save. Check the numbers and try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card pad="default" className="flex flex-col gap-3" data-part="seller-pricing">
      <CardTitle>What sellers pay</CardTitle>
      <p className="m-0 text-body text-muted-foreground">
        Sales up to ₹{Number(threshold).toLocaleString('en-IN')} in a month: ₹{Number(subscription).toLocaleString('en-IN')} plus GST. Above that: {rate}% on all of them, and no subscription.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Subscription, ₹ a month"><Input id="p-sub" inputMode="decimal" value={subscription} onChange={(e) => setSubscription(e.target.value)} /></Field>
        <Field label="Sales line, ₹ a month"><Input id="p-line" inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></Field>
        <Field label="Commission for new sellers, %" hint="A seller already approved keeps its own rate."><Input id="p-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Due, days after the 1st"><Input id="p-due" inputMode="numeric" value={dueDays} onChange={(e) => setDueDays(e.target.value)} /></Field>
          <Field label="Hidden, days after that"><Input id="p-grace" inputMode="numeric" value={graceDays} onChange={(e) => setGraceDays(e.target.value)} /></Field>
        </div>
      </div>
      <Field label="Why it is changing"><Input id="p-why" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      {!sane ? <p role="alert" className="m-0 text-body text-destructive">Check the numbers: commission up to 50%, due within 28 days, hidden within 60.</p> : null}
      {problem ? <p role="alert" className="m-0 text-body text-destructive">{problem}</p> : null}
      <div><Button onClick={() => void save()} disabled={busy || !sane || reason.trim().length < 3} data-action="save-pricing">Save from now</Button></div>
    </Card>
  );
}

function FeeCard({ fee, history, source, onSaved }: { fee: FeeTerms; history: FeeChange[]; source: SellersSource; onSaved: () => void }) {
  const [rate, setRate] = useState(String(fee.rateBp / 100));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const rateBp = Math.round(Number(rate) * 100);
  const sane = Number.isInteger(rateBp) && rateBp >= 0 && rateBp <= 5000;
  const example = Math.floor((100000 * (sane ? rateBp : 0)) / 10000);
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await source.setFee(rateBp, reason.trim());
      setReason('');
      onSaved();
    } catch (error) {
      setProblem(error instanceof SellersError && error.status === 0 ? 'You are offline. Nothing was saved.' : error instanceof SellersError && error.status === 403 ? 'Your role can read this, not change it.' : 'That did not save. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card pad="default" className="flex flex-col gap-3" data-part="buyer-fee">
      <CardTitle>What buyers pay</CardTitle>
      <p className="m-0 text-body text-muted-foreground">
        A platform fee on every order, shown before they pay, with {percent(fee.gstRateBp)} GST on top. On ₹1,000 of goods at {sane ? rate : '?'}%, the fee is {rupees(example)} and the buyer pays {rupees(100000 + example + Math.floor((example * fee.gstRateBp + 5000) / 10000))}.
      </p>
      <div className="max-w-[12rem]">
        <Field label="Platform fee, %"><Input id="f-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
      </div>
      <Field label="Why it is changing"><Input id="f-why" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      {!sane ? <p role="alert" className="m-0 text-body text-destructive">The fee can be from 0% to 50%.</p> : null}
      {problem ? <p role="alert" className="m-0 text-body text-destructive">{problem}</p> : null}
      <div><Button onClick={() => void save()} disabled={busy || !sane || reason.trim().length < 3 || rateBp === fee.rateBp} data-action="save-fee">Save from now</Button></div>
      <div className="border-t border-border pt-3">
        <p className="m-0 mb-1.5 text-body font-semibold">Changes</p>
        {history.length === 0 ? (
          <p className="m-0 text-body text-muted-foreground">Still the starting {percent(fee.rateBp)}. Nobody has changed it.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {history.slice(0, 6).map((h) => (
              <li key={h.id} className="text-body">
                <b className="tabular-nums">{percent(h.rateBp)}</b> from {dayName(h.effectiveFrom)} <span className="text-muted-foreground">· {h.setBy}: {h.reason}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
