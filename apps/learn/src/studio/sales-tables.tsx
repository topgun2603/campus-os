'use client';

/**
 * The Sales page's two tables (S4-PUB-23), on the data-table kit: sales per
 * course for the period chosen above, and every payout line. Each searches,
 * filters, sorts and pages on the server; the two keep apart in the URL (c.
 * and p.). Money is in rupees, tabular, so columns line up digit for digit.
 */
import { CalendarCheck2, CircleAlert, Clock3, RotateCcw, type LucideIcon } from 'lucide-react';
import { DataTable, type Column } from '../data/data-table.tsx';
import type { ListSpec } from '../data/list-state.ts';
import { cn } from '../lib/cn.ts';
import { rupees } from '../market.ts';
import { Badge } from '../ui/badge.tsx';
import type { CourseSales, PayoutLine } from './sales-bff.ts';
import type { SalesStrings } from './sales-strings.ts';

interface CoursePage {
  items: CourseSales[];
  total: number;
  page: number;
  pageSize: number;
}

interface LinePage {
  items: PayoutLine[];
  total: number;
  page: number;
  pageSize: number;
  facets: { state: Record<PayoutLine['state'], number> };
}

export const COURSE_SALES_SPEC: ListSpec = {
  prefix: 'c.',
  pageSizes: [10, 20, 50],
  defaultPageSize: 10,
  defaultSort: { id: 'sales', desc: true },
  sorts: {
    sales: { asc: 'sales_asc', desc: 'sales_desc' },
    orders: { asc: 'orders_asc', desc: 'orders_desc' },
    net: { asc: 'net_asc', desc: 'net_desc' },
    title: { asc: 'title_asc', desc: 'title_desc' },
  },
  filters: [],
};

export const PAYOUT_LINES_SPEC: ListSpec = {
  prefix: 'p.',
  pageSizes: [10, 20, 50],
  defaultPageSize: 10,
  defaultSort: null,
  sorts: { settledOn: { asc: 'oldest', desc: 'newest' }, net: { asc: 'net_asc', desc: 'net_desc' } },
  filters: ['states', 'from', 'to'],
  single: ['from', 'to'],
};

const money = (paise: number, minus = false, strong = false) => (
  <span className={cn('tabular-nums', strong ? 'font-extrabold text-primary' : 'font-semibold', paise === 0 && !strong && 'text-muted-foreground')}>
    {paise === 0 && !strong ? '—' : `${minus ? '− ' : ''}${rupees(paise)}`}
  </span>
);

export function CourseSalesTable({ s, from, to, url = '/api/studio/sales/courses' }: { s: SalesStrings; from: string | null; to: string | null; url?: string }) {
  const period = new URLSearchParams();
  if (from) period.set('from', from);
  if (to) period.set('to', to);
  const right = 'text-right [&>button]:ml-auto';
  const columns: Column<CourseSales>[] = [
    {
      id: 'title',
      header: s.colCourse,
      accessorFn: (c) => c.title,
      enableHiding: false,
      className: 'min-w-[200px]',
      cell: (x) => (
        <span className="grid">
          <span className="font-semibold">{x.row.original.title}</span>
          {x.row.original.refundedCount ? <span className="text-xs text-muted-foreground">{s.refundedCount(x.row.original.refundedCount)}</span> : null}
        </span>
      ),
    },
    { id: 'orders', header: s.colOrders, accessorFn: (c) => c.orderCount, className: right, cell: (x) => <span className="tabular-nums">{x.row.original.orderCount}</span> },
    { id: 'sales', header: s.colSales, accessorFn: (c) => c.salesPaise, className: right, cell: (x) => money(x.row.original.salesPaise) },
    { id: 'refunds', header: s.colRefunds, accessorFn: (c) => c.refundsPaise, className: right, cell: (x) => money(x.row.original.refundsPaise, true) },
    {
      id: 'commission',
      header: s.colCommission,
      accessorFn: (c) => c.commissionPaise + c.commissionTaxPaise,
      className: right,
      cell: (x) => money(x.row.original.commissionPaise + x.row.original.commissionTaxPaise, true),
    },
    { id: 'net', header: s.colNet, accessorFn: (c) => c.netPaise, enableHiding: false, className: right, cell: (x) => money(x.row.original.netPaise, false, true) },
  ];
  return (
    <section aria-labelledby="by-course-h" className="grid gap-4" data-part="by-course">
      <h2 id="by-course-h" className="text-xl font-extrabold tracking-tight">
        {s.byCourse}
      </h2>
      <DataTable<CourseSales, CoursePage>
        id="studio-sales-courses"
        url={`${url}${period.size ? `?${period}` : ''}`}
        label={s.byCourse}
        spec={COURSE_SALES_SPEC}
        columns={columns}
        rowId={(c) => c.courseId}
        searchPlaceholder={s.searchCourses}
        empty={{ title: s.noSalesTitle, body: s.noSalesBody }}
        card={(c) => (
          <div className="grid gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-semibold">{c.title}</p>
              {money(c.netPaise, false, true)}
            </div>
            <p className="text-[13px] text-muted-foreground">
              {s.salesCount(c.orderCount)} · {rupees(c.salesPaise)}
              {c.refundsPaise ? ` · ${s.colRefunds} − ${rupees(c.refundsPaise)}` : ''}
            </p>
          </div>
        )}
      />
    </section>
  );
}

const LOOK: Record<PayoutLine['state'], { Icon: LucideIcon; badge: string }> = {
  settled: { Icon: CalendarCheck2, badge: 'border-transparent bg-primary text-primary-foreground' },
  pending: { Icon: Clock3, badge: 'border-transparent bg-highlight text-highlight-foreground' },
  failed: { Icon: CircleAlert, badge: 'border-destructive/25 bg-destructive/10 text-destructive' },
  reversed: { Icon: RotateCcw, badge: 'border-destructive/25 bg-destructive/10 text-destructive' },
};

function StateBadge({ s, state }: { s: SalesStrings; state: PayoutLine['state'] }) {
  const { Icon, badge } = LOOK[state];
  return (
    <Badge className={cn('gap-1 px-2 py-0.5 text-[12px] font-bold', badge)}>
      <Icon className="size-3" aria-hidden="true" />
      {s.payoutState[state]}
    </Badge>
  );
}

export function PayoutLinesTable({ s, url = '/api/studio/sales/payouts' }: { s: SalesStrings; url?: string }) {
  const right = 'text-right [&>button]:ml-auto';
  const columns: Column<PayoutLine>[] = [
    {
      id: 'settledOn',
      header: s.colPaidOn,
      accessorFn: (l) => l.settledOn,
      enableHiding: false,
      className: 'whitespace-nowrap',
      cell: (x) => {
        const l = x.row.original;
        return <span className="font-semibold">{l.settledOn ? s.dayOf(l.settledOn) : l.state === 'failed' ? s.failedShort : s.pendingShort}</span>;
      },
    },
    { id: 'state', header: s.colState, accessorFn: (l) => l.state, cell: (x) => <StateBadge s={s} state={x.row.original.state} /> },
    { id: 'orders', header: s.colOrders, accessorFn: (l) => l.orderCount, className: right, cell: (x) => <span className="tabular-nums">{x.row.original.orderCount}</span> },
    { id: 'refunds', header: s.colRefunds, accessorFn: (l) => l.refundsPaise, className: right, hiddenByDefault: true, cell: (x) => money(x.row.original.refundsPaise, true) },
    { id: 'net', header: s.colNet, accessorFn: (l) => l.netPaise, enableHiding: false, className: right, cell: (x) => money(x.row.original.netPaise, false, true) },
    {
      id: 'bank',
      header: s.colBank,
      accessorFn: (l) => l.settledPaise,
      className: right,
      cell: (x) => {
        const l = x.row.original;
        if (l.settledPaise === null) return <span className="text-muted-foreground">—</span>;
        const off = l.settledPaise !== l.netPaise;
        return <span className={cn('tabular-nums font-semibold', off && 'text-destructive')}>{rupees(l.settledPaise)}</span>;
      },
    },
  ];
  return (
    <DataTable<PayoutLine, LinePage>
      id="studio-payout-lines"
      url={url}
      label={s.payoutsTitle}
      spec={PAYOUT_LINES_SPEC}
      columns={columns}
      rowId={(l) => l.settlementRef ?? l.state}
      search={false}
      dates
      facets={[
        {
          name: 'states',
          title: s.colState,
          options: (['pending', 'settled', 'failed', 'reversed'] as const).map((k) => ({ value: k, label: s.payoutState[k] ?? k })),
          counts: (p) => p.facets.state,
        },
      ]}
      empty={{ title: s.payoutsEmptyTitle, body: s.payoutsEmpty }}
      card={(l) => (
        <div className="flex items-center justify-between gap-3">
          <span className="grid gap-1">
            <span className="font-semibold">{l.settledOn ? s.dayOf(l.settledOn) : l.state === 'failed' ? s.failedShort : s.pendingShort}</span>
            <StateBadge s={s} state={l.state} />
          </span>
          {money(l.netPaise, false, true)}
        </div>
      )}
    />
  );
}
