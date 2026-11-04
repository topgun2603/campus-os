'use client';

/**
 * What the seller pays (S4-MKT-09, ADR-0032): the rule in plain words, where this
 * month stands against the line, and each month's charge. A charge is paid here, in
 * Razorpay's own window; this page never says a payment went through. The API does,
 * once Razorpay has told it.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BadgeIndianRupee, CreditCard, EyeOff, ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { postJson } from '../auth/client.ts';
import { DataTable, type Column, type Facet } from '../data/data-table.tsx';
import type { ListSpec } from '../data/list-state.ts';
import type { Page } from '../data/use-list.ts';
import { cn } from '../lib/cn.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Spinner, useOnline } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { StateView, stateOf } from '../ui/states.tsx';
import type { SellerCharge, VendorPlan } from '../vendor/model.ts';
import { chargeLabel, monthLabel, percent, planStanding, rupees, rupeesWhole } from '../vendor/model.ts';
import { errorKind, getJson, useSignInOnExpiry } from './data.ts';
import { PageHead, Panel } from './parts.tsx';

export const CHARGE_SPEC: ListSpec = {
  pageSizes: [12, 24],
  defaultPageSize: 12,
  defaultSort: { id: 'month', desc: true },
  sorts: { month: { asc: 'oldest', desc: 'newest' } },
  filters: ['state'],
};

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const CHECKOUT_JS = 'https://checkout.razorpay.com/v1/checkout.js';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadCheckout(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = CHECKOUT_JS;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

function PayButton({ charge, size = 'xs' }: { charge: SellerCharge; size?: 'xs' | 'default' | 'lg' }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (charge.state !== 'due') return null;

  const pay = async () => {
    setBusy(true);
    setProblem(null);
    const r = await postJson<{ orderId: string; amountPaise: number; currency: string; keyId: string }>(`/api/vendor/plan/charges/${charge.id}/pay`, {});
    if (!r.ok) {
      setBusy(false);
      setProblem(
        r.error === 'paymentsOff'
          ? 'Online payment opens soon. To pay now, send it by bank or UPI and give the seller team the reference.'
          : r.error === 'conflict'
            ? 'This charge has already been settled. Refresh the page.'
            : r.error === 'offline'
              ? 'You are offline. Nothing was charged.'
              : 'The payment could not be opened just now. Nothing was charged. Try again in a moment.',
      );
      return;
    }
    if (!(await loadCheckout()) || !window.Razorpay) {
      setBusy(false);
      setProblem('The payment window did not load. Nothing was charged. Check your connection and try again.');
      return;
    }
    new window.Razorpay({
      key: r.data.keyId,
      order_id: r.data.orderId,
      amount: r.data.amountPaise,
      currency: r.data.currency,
      name: 'Campus Seller',
      description: chargeLabel(charge),
      // The window has closed: the API decides, once Razorpay has told it.
      handler: () => void client.invalidateQueries(),
      modal: { ondismiss: () => setBusy(false) },
    }).open();
  };

  return (
    <span className="inline-grid justify-items-end gap-1.5" onClick={(e) => e.stopPropagation()}>
      <Button size={size} onClick={() => void pay()} disabled={busy} data-action="pay-charge">
        {busy ? <Spinner /> : <CreditCard aria-hidden="true" />}
        Pay {rupees(charge.totalPaise)}
      </Button>
      {problem ? (
        <span role="alert" className="max-w-xs text-right text-[12.5px] text-destructive">
          {problem}
        </span>
      ) : null}
    </span>
  );
}

function StatePill({ charge }: { charge: SellerCharge }) {
  if (charge.state === 'paid') return <Badge variant="mint">Paid</Badge>;
  if (charge.state === 'nil') return <Badge variant="neutral">Nothing to pay</Badge>;
  if (charge.hidden) return <Badge variant="rose">Overdue, shop hidden</Badge>;
  if (charge.overdue) return <Badge variant="rose">Overdue</Badge>;
  return <Badge variant="amber">Due {day(charge.dueOn)}</Badge>;
}

export function PlanApp() {
  const online = useOnline();
  const q = useQuery({ queryKey: ['plan'], queryFn: () => getJson<VendorPlan>('/api/vendor/plan') });
  useSignInOnExpiry(q.error);
  const head = <PageHead title="Plan and charges" body="What you pay to sell here, and each month’s charge." />;

  if (q.isError) {
    const kind = stateOf(errorKind(q.error, online));
    return (
      <div data-view="plan">
        {head}
        <div className="rounded-card border bg-card shadow-soft">
          <StateView kind={kind} onRetry={kind === 'forbidden' ? undefined : () => void q.refetch()} />
        </div>
      </div>
    );
  }
  if (!q.data) {
    return (
      <div data-view="plan" data-state="loading">
        {head}
        <div className="grid gap-5 lg:grid-cols-2">
          <Skeleton className="h-52 w-full rounded-card" />
          <Skeleton className="h-52 w-full rounded-card" />
        </div>
        <Skeleton className="mt-5 h-64 w-full rounded-card" />
      </div>
    );
  }

  const plan = q.data;
  const standing = planStanding(plan);
  const columns: Column<SellerCharge>[] = [
    { id: 'month', header: 'Month', enableHiding: false, cell: ({ row }) => <span className="font-semibold text-ink">{monthLabel(row.original.month)}</span> },
    { id: 'for', header: 'For', cell: ({ row }) => <span className="text-ink">{chargeLabel(row.original)}</span> },
    { id: 'sales', header: 'Sales', className: 'text-right', cell: ({ row }) => <span className="tabular text-muted-foreground">{rupees(row.original.salesPaise)}</span> },
    { id: 'total', header: 'To pay', className: 'text-right', cell: ({ row }) => <span className="font-semibold text-ink tabular">{rupees(row.original.totalPaise)}</span> },
    { id: 'state', header: 'Status', enableHiding: false, cell: ({ row }) => <StatePill charge={row.original} /> },
    { id: 'action', header: '', enableHiding: false, cell: ({ row }) => <PayButton charge={row.original} /> },
  ];
  const facets: Facet<Page<SellerCharge> & { counts: Record<string, Record<string, number>> }>[] = [
    { name: 'state', title: 'Status', options: [{ value: 'due', label: 'To pay' }, { value: 'paid', label: 'Paid' }, { value: 'nil', label: 'Nothing to pay' }], counts: (p) => p.counts['state'] ?? {} },
  ];

  return (
    <div data-view="plan">
      {head}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="This month" description={monthLabel(plan.month)}>
          <p className="text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink tabular">{rupees(plan.salesThisMonthPaise)}</p>
          <p className="mt-1 text-[13.5px] text-muted-foreground">sold so far, before GST</p>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Sales against the line" aria-valuemin={0} aria-valuemax={100} aria-valuenow={standing.percent}>
            <div className={cn('h-full rounded-full', standing.over ? 'bg-primary' : 'bg-[color-mix(in_oklab,var(--warning)_75%,white)]')} style={{ width: `${standing.percent}%` }} />
          </div>
          <p className="mt-2 text-[14px] text-ink" data-part="standing">
            {standing.words}
          </p>
        </Panel>
        <Panel title="How it works">
          <ul className="grid gap-3 text-[14.5px] text-ink">
            <li className="flex gap-2.5">
              <BadgeIndianRupee className="mt-0.5 size-[18px] flex-none text-primary" aria-hidden="true" />
              <span>
                Sales up to {rupeesWhole(plan.thresholdPaise)} in a month: <b>{rupeesWhole(plan.subscriptionPaise)}</b> plus {percent(plan.gstRateBp)} GST, even in a month with no sales.
                {plan.waivedThisMonth ? ' Waived for you this month.' : ''}
              </span>
            </li>
            <li className="flex gap-2.5">
              <ReceiptText className="mt-0.5 size-[18px] flex-none text-primary" aria-hidden="true" />
              <span>
                Above that: <b>{percent(plan.rateBp)}</b> plus GST on all of that month’s sales, and no subscription.
              </span>
            </li>
            <li className="flex gap-2.5">
              <AlertTriangle className="mt-0.5 size-[18px] flex-none text-primary" aria-hidden="true" />
              <span>A charge left unpaid a week after its due date hides your shop from search, and it takes no new orders until it is paid. Orders already placed carry on.</span>
            </li>
          </ul>
        </Panel>
      </div>
      <h2 className="mb-3 mt-8 text-[17px] font-semibold text-ink">Your charges</h2>
      <DataTable<SellerCharge, Page<SellerCharge> & { counts: Record<string, Record<string, number>> }>
        id="charges"
        url="/api/vendor/plan/charges"
        label="Charges"
        spec={CHARGE_SPEC}
        columns={columns}
        rowId={(c) => c.id}
        facets={facets}
        search={false}
        signInHref="/sign-in?reason=expired&next=/plan"
        card={(c) => (
          <div className="grid gap-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-ink">{monthLabel(c.month)}</p>
                <p className="text-[14px] text-muted-foreground">{chargeLabel(c)}</p>
              </div>
              <StatePill charge={c} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="font-semibold text-ink tabular">{rupees(c.totalPaise)}</p>
              <PayButton charge={c} />
            </div>
          </div>
        )}
        empty={{ title: 'No charges yet', body: 'Your first charge comes on the 1st of next month, for this month.' }}
      />
    </div>
  );
}

/** Across the top of every page while something is owed: what, and what happens next. */
export function PlanNotice() {
  const q = useQuery({ queryKey: ['plan'], queryFn: () => getJson<VendorPlan>('/api/vendor/plan'), retry: false });
  const due = q.data?.charges.filter((c) => c.state === 'due') ?? [];
  const first = [...due].sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0];
  if (!first || !q.data) return null;
  const hidden = q.data.hidden;
  if (!hidden && !first.overdue && new Date(`${first.dueOn}T00:00:00Z`).getTime() - Date.now() > 8 * 86_400_000) return null;
  return (
    <a
      href="/plan"
      data-part="plan-notice"
      data-hidden={hidden}
      className={cn('mb-5 flex items-center gap-3 rounded-card border p-4', hidden ? 'border-destructive/40 bg-destructive/[0.06]' : 'border-warning/40 bg-[color-mix(in_oklab,var(--warning)_10%,white)]')}
    >
      <span className={cn('grid size-10 flex-none place-items-center rounded-[12px]', hidden ? 'bg-destructive text-white' : 'bg-[color-mix(in_oklab,var(--warning)_80%,white)] text-ink')}>
        {hidden ? <EyeOff className="size-5" aria-hidden="true" /> : <AlertTriangle className="size-5" aria-hidden="true" />}
      </span>
      <span className="min-w-0">
        <span className="block font-semibold text-ink">{hidden ? 'Your shop is hidden from buyers' : first.overdue ? 'A charge is overdue' : `A charge is due on ${day(first.dueOn)}`}</span>
        <span className="block text-[13.5px] text-muted-foreground">
          {hidden ? `Pay ${rupees(q.data.owedPaise)} to come back into search and take new orders. Orders already placed carry on.` : `Pay ${rupees(q.data.owedPaise)} by ${day(first.hiddenAfter)}, or your shop will be hidden from search.`}
        </span>
      </span>
    </a>
  );
}

