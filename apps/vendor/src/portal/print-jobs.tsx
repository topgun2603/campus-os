'use client';

/**
 * A xerox shop's job queue (S4-PUB-36): every paid order with a file to print, what to
 * print from it, the file itself, and the order's next move. A file opens through this
 * site's route and the API's check that the job is paid and this shop's, each time, and
 * nothing else about a buyer is shown beyond what collection needs.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Image as ImageIcon, Inbox, KeyRound, PackageCheck, Printer, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { DataTable, type Column, type Facet } from '../data/data-table.tsx';
import type { ListSpec } from '../data/list-state.ts';
import type { Page } from '../data/use-list.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Alert } from '../ui/form.tsx';
import type { OrderLine, VendorOrder, VendorShop } from '../vendor/model.ts';
import { orderRef, rupees, soldAt } from '../vendor/model.ts';
import { getJson } from './data.ts';
import { MoveButton } from './orders.tsx';
import { OpenFileButton } from './print-file.tsx';
import { ORDER_LABEL, OrderPill, PageHead } from './parts.tsx';

export interface PrintJobsPage extends Page<VendorOrder> {
  counts: Record<string, Record<string, number>>;
  summary: { toAccept: number; toPrint: number; toCollect: number };
}

const SPEC: ListSpec = {
  pageSizes: [10, 25, 50],
  defaultPageSize: 10,
  defaultSort: { id: 'placed', desc: true },
  sorts: { placed: { asc: 'oldest', desc: 'newest' } },
  filters: ['status', 'from', 'to'],
};

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

const printsOf = (o: VendorOrder): OrderLine[] => o.lines.filter((l) => l.print);

/** One file: its name, every choice the buyer made as a chip the person at the machine can read, and the file. */
function Job({ order, line }: { order: VendorOrder; line: OrderLine }) {
  const print = line.print;
  if (!print) return null;
  const picture = (print.job as { kind?: unknown }).kind === 'image';
  const Icon = picture ? ImageIcon : FileText;
  return (
    <div className="rounded-[14px] border bg-background p-3" data-part="print-job">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <Icon className="size-[18px] flex-none text-primary" aria-hidden="true" />
        <p className="min-w-0 flex-1 basis-40 break-words text-[14.5px] font-medium text-ink">{print.fileName ?? 'A deleted file'}</p>
        <OpenFileButton order={order} line={line} />
      </div>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {print.label.split(' · ').map((part) => (
          <li key={part} className="rounded-md bg-accent/70 px-2 py-0.5 text-[13px] font-medium text-accent-foreground">
            {part}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Jobs({ order }: { order: VendorOrder }) {
  const others = order.lines.length - printsOf(order).length;
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
      {printsOf(order).map((l, i) => (
        <Job key={`${l.skuCode}-${i}`} order={order} line={l} />
      ))}
      {others > 0 ? <p className="text-[13px] text-muted-foreground">And {others} other {others === 1 ? 'item' : 'items'} on this order.</p> : null}
    </div>
  );
}

export function PrintJobsApp() {
  const client = useQueryClient();
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => getJson<VendorShop>('/api/vendor/shop') });
  const [toast, setToast] = useState<string | null>(null);
  const moved = (o: VendorOrder, done: string) => {
    setToast(`${done}: ${orderRef(o.id)}.`);
    void client.invalidateQueries();
  };

  const columns: Column<VendorOrder>[] = [
    {
      id: 'placed',
      header: 'Order',
      enableHiding: false,
      cell: ({ row }) => (
        <div className="min-w-[7rem]">
          <p className="font-semibold text-ink">{orderRef(row.original.id)}</p>
          <p className="text-[13px] text-muted-foreground">{when(soldAt(row.original))}</p>
          <p className="truncate text-[13px] text-muted-foreground">{row.original.shipTo.name}</p>
        </div>
      ),
    },
    { id: 'jobs', header: 'What to print', enableHiding: false, cell: ({ row }) => <div className="min-w-[16rem]"><Jobs order={row.original} /></div> },
    { id: 'total', header: 'Total', className: 'text-right', cell: ({ row }) => <span className="font-semibold text-ink tabular">{rupees(row.original.totalPaise)}</span> },
    { id: 'status', header: 'Status', enableHiding: false, cell: ({ row }) => <OrderPill status={row.original.status} /> },
    { id: 'action', header: 'Next', enableHiding: false, cell: ({ row }) => <MoveButton order={row.original} onMoved={moved} /> },
  ];

  const facets: Facet<PrintJobsPage>[] = [
    {
      name: 'status',
      title: 'Status',
      options: (['paid', 'accepted', 'ready_for_pickup', 'shipped', 'delivered', 'collected', 'cancelled', 'refunded'] as const).map((v) => ({ value: v, label: ORDER_LABEL[v] })),
      counts: (p) => p.counts['status'] ?? {},
    },
  ];

  const notTaking = shop.data && !shop.data.printRates;

  return (
    <div data-view="print-jobs">
      <PageHead
        title="Print jobs"
        body="Files buyers have paid to print. Open the file, print what it says, and mark it ready."
        actions={
          <Button asChild variant="outline" size="sm">
            <a href="/print/rates">
              <Settings2 aria-hidden="true" />
              Your print rates
            </a>
          </Button>
        }
      />
      {notTaking ? (
        <div className="mb-5 flex flex-col gap-3 rounded-card border border-primary/25 bg-accent/60 p-4 sm:flex-row sm:items-center sm:justify-between" data-part="no-rates">
          <p className="flex items-start gap-2.5 text-[14.5px] text-ink">
            <Printer className="mt-0.5 size-[18px] flex-none text-primary" aria-hidden="true" />
            <span>
              <span className="block font-semibold">You are not taking print jobs</span>
              Set your prices and buyers near you can send you files.
            </span>
          </p>
          <Button asChild size="sm">
            <a href="/print/rates">Set your print rates</a>
          </Button>
        </div>
      ) : null}
      {toast ? (
        <Alert tone="success" className="mb-5">
          {toast}
        </Alert>
      ) : null}
      <DataTable<VendorOrder, PrintJobsPage>
        id="print-jobs"
        url="/api/vendor/print-jobs"
        label="Print jobs"
        spec={SPEC}
        columns={columns}
        rowId={(o) => o.id}
        facets={facets}
        dates
        searchPlaceholder="Search file names, orders, buyers"
        signInHref="/sign-in?reason=expired&next=/print"
        above={(p) => (p ? <Tiles page={p} /> : <TilesSkeleton />)}
        card={(o) => (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-ink">{orderRef(o.id)}</p>
                <p className="truncate text-[13.5px] text-muted-foreground">
                  {o.shipTo.name} · {when(soldAt(o))}
                </p>
              </div>
              <OrderPill status={o.status} />
            </div>
            <Jobs order={o} />
            <div className="flex items-center justify-between gap-3">
              <p className="font-semibold text-ink tabular">{rupees(o.totalPaise)}</p>
              <MoveButton order={o} onMoved={moved} />
            </div>
          </div>
        )}
        empty={{
          title: 'No print jobs yet',
          body: 'When a buyer pays to print a file with you, it lands here.',
          view: (
            <div className="grid place-items-center gap-3 px-6 py-16 text-center" data-state="empty">
              <span className="grid size-14 place-items-center rounded-2xl bg-accent text-primary">
                <Inbox className="size-6" aria-hidden="true" />
              </span>
              <p className="text-lg font-semibold text-ink">No print jobs yet</p>
              <p className="max-w-sm text-[15px] text-muted-foreground">When a buyer pays to print a file with you, it lands here.</p>
            </div>
          ),
        }}
      />
    </div>
  );
}

function Tiles({ page }: { page: PrintJobsPage }) {
  const tiles = [
    { label: 'To accept', value: page.summary.toAccept, Icon: Inbox, tone: 'bg-accent text-primary', href: '?status=paid' },
    { label: 'To print', value: page.summary.toPrint, Icon: Printer, tone: 'bg-[color-mix(in_oklab,var(--warning)_14%,white)] text-[color-mix(in_oklab,var(--warning)_78%,black)]', href: '?status=accepted' },
    { label: 'Ready to collect', value: page.summary.toCollect, Icon: page.summary.toCollect > 0 ? KeyRound : PackageCheck, tone: 'bg-[color-mix(in_oklab,var(--cover4-from)_10%,white)] text-cover4', href: '?status=ready_for_pickup' },
  ];
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-3" data-part="summary">
      {tiles.map((t) => (
        <a key={t.label} href={t.href} className="flex flex-col gap-2 rounded-card border bg-card p-3 shadow-soft transition-colors hover:border-primary/30 sm:flex-row sm:items-center sm:gap-3.5 sm:p-4">
          <span className={cn('grid size-9 place-items-center rounded-[12px] sm:size-11', t.tone)}>
            <t.Icon className="size-[18px] sm:size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[12.5px] leading-tight text-muted-foreground sm:text-[13px]">{t.label}</p>
            <p className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-ink tabular sm:text-[22px]">{t.value}</p>
          </div>
        </a>
      ))}
    </div>
  );
}

function TilesSkeleton() {
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-3" data-state="loading">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-[92px] rounded-card border bg-card shadow-soft sm:h-[78px]" />
      ))}
    </div>
  );
}
