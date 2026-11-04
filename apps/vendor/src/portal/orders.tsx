'use client';

/**
 * Orders (S4-PUB-28): every paid order at every school the seller is
 * approved for, as a DataTable - search, status and escrow filters, a date
 * range with Custom From/To, sort and pages, all in the URL. A row opens the
 * order: what to send, where, and what it pays. The one next move - accept,
 * dispatch, deliver - is a button on the row and in the order, confirmed
 * first, and refused by the API if it is not the next one.
 *
 * What a seller sees of a buyer is the delivery minimum (ADR-0022): a name,
 * a phone, an address and a pincode. Never the child, the class or the
 * family's account.
 */
import { useQueryClient } from '@tanstack/react-query';
import { Banknote, CheckCircle2, Inbox, KeyRound, MapPin, PackageCheck, Phone, Store, Truck } from 'lucide-react';
import { useState } from 'react';
import { postJson } from '../auth/client.ts';
import { DataTable, type Column, type Facet } from '../data/data-table.tsx';
import type { ListSpec } from '../data/list-state.ts';
import type { Page } from '../data/use-list.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert } from '../ui/form.tsx';
import { Spinner } from '../ui/motion.tsx';
import type { VendorOrder } from '../vendor/model.ts';
import { nextMove, orderRef, percent, rupees, soldAt, units } from '../vendor/model.ts';
import { CallOffButton, HandOverButton } from './hand-over.tsx';
import { OpenFileButton } from './print-file.tsx';
import { ESCROW_LABEL, EscrowPill, ORDER_LABEL, OrderPill, PageHead } from './parts.tsx';

export interface OrdersPage extends Page<VendorOrder> {
  counts: Record<string, Record<string, number>>;
  summary: { toAccept: number; toShip: number; inTransit: number; toCollect: number; units: number };
}

export const ORDER_SPEC: ListSpec = {
  pageSizes: [10, 25, 50],
  defaultPageSize: 10,
  defaultSort: { id: 'placed', desc: true },
  sorts: {
    placed: { asc: 'oldest', desc: 'newest' },
    total: { asc: 'lowest', desc: 'highest' },
    school: { asc: 'school', desc: 'school' },
  },
  filters: ['status', 'escrow', 'from', 'to'],
};

const MOVE_WORDS = {
  accepted: { button: 'Accept', Icon: PackageCheck, title: 'Accept this order?', body: 'You commit to fulfilling it. The buyer is told it is being prepared.', done: 'Accepted' },
  shipped: { button: 'Dispatch', Icon: Truck, title: 'Mark it dispatched?', body: 'Your share is released from escrow into the next settlement.', done: 'Dispatched' },
  delivered: { button: 'Delivered', Icon: CheckCircle2, title: 'Mark it delivered?', body: 'Only once it has reached the buyer. This closes the order.', done: 'Delivered' },
  ready_for_pickup: { button: 'It is ready', Icon: Store, title: 'Is it ready to collect?', body: 'Set it aside at your counter. The buyer is told they can come for it.', done: 'Ready to collect' },
} as const;

/** What a move means on this order: a cash order has no escrow, and the seller takes money at the end of it. */
function moveBody(order: VendorOrder, to: keyof typeof MOVE_WORDS): string {
  if (!order.cash) return MOVE_WORDS[to].body;
  if (to === 'shipped') return 'A cash order: nothing is held in escrow. You take the money when it is delivered.';
  if (to === 'delivered') return `Only once it has reached the buyer and you have taken ${rupees(order.collectPaise ?? 0)} in cash. This records what you owe the platform on it.`;
  return MOVE_WORDS[to].body;
}

const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
const dateOnly = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export function MoveButton({ order, onMoved, size = 'xs' }: { order: VendorOrder; onMoved: (o: VendorOrder, done: string) => void; size?: 'xs' | 'default' }) {
  const to = nextMove(order);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!to) return null;
  if (to === 'collected') return <HandOverButton order={order} onMoved={onMoved} size={size} />;
  const w = MOVE_WORDS[to];
  const go = async () => {
    setBusy(true);
    setError(null);
    const r = await postJson<VendorOrder>(`/api/vendor/orders/${order.id}/status`, { to });
    setBusy(false);
    if (r.ok) {
      setOpen(false);
      onMoved(r.data, w.done);
    } else
      setError(
        r.error === 'conflict'
          ? to === 'accepted'
            ? 'This order cannot be accepted now - it may have moved already, or your account is not approved to accept orders.'
            : 'This order has already moved on. Refresh the list to see where it is.'
          : r.error === 'offline'
            ? 'You are offline. Nothing was changed.'
            : 'That did not go through. Nothing was changed - try again.',
      );
  };
  return (
    // Clicks inside the confirm dialog bubble through React's tree, not the DOM's: kept from the row.
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <Button
        size={size}
        variant={to === 'accepted' ? 'default' : 'outline'}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        data-move={to}
      >
        <w.Icon aria-hidden="true" />
        {w.button}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={w.title}
        description={`${orderRef(order.id)} · ${order.schoolName ?? 'A local buyer'} · ${rupees(order.totalPaise)}`}
        closeLabel="Close"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Not yet
            </Button>
            <Button onClick={() => void go()} disabled={busy}>
              {busy ? <Spinner /> : <w.Icon aria-hidden="true" />}
              {w.button}
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-muted-foreground">{moveBody(order, to)}</p>
        {error ? <Alert className="mt-4">{error}</Alert> : null}
      </Dialog>
    </span>
  );
}

function OrderDetail({ order, open, onOpenChange, onMoved }: { order: VendorOrder | null; open: boolean; onOpenChange: (o: boolean) => void; onMoved: (o: VendorOrder, done: string) => void }) {
  if (!order) return null;
  const pickup = order.fulfilment === 'pickup';
  const steps: [string, string | null][] = [
    [order.cash ? 'Placed' : 'Paid', soldAt(order)],
    ['Accepted', order.acceptedAt],
    [pickup ? 'Ready' : 'Dispatched', pickup ? (order.readyAt ?? null) : order.shippedAt],
    [pickup ? 'Collected' : 'Delivered', pickup ? (order.collectedAt ?? null) : order.deliveredAt],
  ];
  const feeInCash = (order.collectPaise ?? 0) - order.totalPaise;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      className="sm:max-w-2xl"
      title={`Order ${orderRef(order.id)}`}
      description={`${order.schoolName ?? 'A local buyer'} · ${order.cash ? 'placed' : 'paid'} ${dateTime(soldAt(order))}`}
      closeLabel="Close"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <CallOffButton order={order} onMoved={onMoved} size="default" />
          <MoveButton order={order} onMoved={onMoved} size="default" />
        </>
      }
    >
      <div className="grid gap-5" data-order={order.id}>
        <div className="flex flex-wrap items-center gap-2">
          <OrderPill status={order.status} />
          <EscrowPill state={order.escrowState} />
          <span className="text-[13px] text-muted-foreground">{order.supplyType === 'intra_state' ? 'Intra-state: CGST + SGST' : 'Inter-state: IGST'}</span>
        </div>
        <ol className="grid grid-cols-4 gap-2">
          {steps.map(([label, at]) => (
            <li key={label} className={cn('rounded-[12px] border px-3 py-2', at ? 'border-primary/25 bg-accent/60' : 'border-dashed')}>
              <p className={cn('text-[12px] font-semibold', at ? 'text-accent-foreground' : 'text-muted-foreground')}>{label}</p>
              <p className="text-[12px] text-muted-foreground">{at ? dateTime(at) : '-'}</p>
            </li>
          ))}
        </ol>
        <div className="grid gap-3 rounded-[16px] border p-4 sm:grid-cols-[auto_minmax(0,1fr)]">
          <span className="grid size-10 place-items-center rounded-[12px] bg-accent text-primary">
            {pickup ? <KeyRound className="size-5" aria-hidden="true" /> : <MapPin className="size-5" aria-hidden="true" />}
          </span>
          <div className="min-w-0">
            <p className="font-semibold text-ink">{order.shipTo.name}</p>
            <p className="text-[14px] text-muted-foreground">
              {pickup ? 'Collecting from your shop. Ask for their code at the counter.' : `${order.shipTo.address}, ${order.shipTo.pincode}`}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-[14px] text-ink">
              <Phone className="size-3.5" aria-hidden="true" />
              <a href={`tel:${order.shipTo.phone}`} className="font-medium hover:text-primary">
                {order.shipTo.phone}
              </a>
            </p>
          </div>
        </div>
        <div className="overflow-x-auto rounded-[16px] border">
          <table className="w-full text-[14px]">
            <thead className="bg-muted/60 text-left text-[12px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-semibold">Item</th>
                <th className="px-3 py-2 text-right font-semibold">Qty</th>
                <th className="px-3 py-2 text-right font-semibold">GST</th>
                <th className="px-3 py-2 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {order.lines.map((l, i) => (
                <tr key={`${l.skuCode}-${i}`}>
                  <td className="px-3 py-2.5">
                    <p className="font-medium text-ink">{l.description}</p>
                    <p className="text-[12px] text-muted-foreground">
                      {l.skuCode} · HSN {l.hsn} · {rupees(l.unitPricePaise)} each
                    </p>
                    {l.print ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <span className="basis-full text-[13px] text-ink">{l.print.label}</span>
                        <OpenFileButton order={order} line={l} />
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular">{l.quantity}</td>
                  <td className="px-3 py-2.5 text-right tabular">
                    {rupees(l.gstPaise)}
                    <span className="block text-[12px] text-muted-foreground">{percent(l.gstRateBp)}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular">{rupees(l.totalPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {order.cash ? (
          <p className="flex items-start gap-2 rounded-[14px] bg-[color-mix(in_oklab,var(--warning)_14%,white)] px-3.5 py-3 text-[14px] text-[color-mix(in_oklab,var(--warning)_70%,black)]">
            <Banknote className="mt-0.5 size-[18px] flex-none" aria-hidden="true" />
            <span>
              <span className="block font-semibold">Take {rupees(order.collectPaise ?? 0)} in cash</span>
              {feeInCash > 0 ? `That is the order and the buyer’s ${rupees(feeInCash)} platform fee, which you pass on to the platform.` : 'Nothing is held in escrow on a cash order.'}
            </span>
          </p>
        ) : null}
        <dl className="grid gap-2 rounded-[16px] bg-muted/50 p-4 text-[14px]">
          {[
            ['Taxable value', rupees(order.taxablePaise)],
            ['GST', rupees(order.gstPaise)],
            ['Order total', rupees(order.totalPaise)],
            ['Platform commission, with its GST', `- ${rupees(order.platformLegPaise)}`],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="tabular text-ink">{v}</dd>
            </div>
          ))}
          <div className="mt-1 flex justify-between gap-3 border-t pt-2 text-[15px] font-semibold">
            <dt>Your share</dt>
            <dd className="tabular text-ink">{rupees(order.vendorLegPaise)}</dd>
          </div>
        </dl>
      </div>
    </Dialog>
  );
}

export function OrdersApp() {
  const client = useQueryClient();
  const [open, setOpen] = useState<VendorOrder | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const moved = (o: VendorOrder, done: string) => {
    setOpen((x) => (x && x.id === o.id ? o : x));
    setToast(`${done}: ${orderRef(o.id)}, ${o.schoolName ?? 'a local buyer'}.`);
    void client.invalidateQueries();
  };

  const columns: Column<VendorOrder>[] = [
    {
      id: 'placed',
      header: 'Order',
      enableHiding: false,
      cell: ({ row }) => (
        <div className="min-w-[8rem]">
          <p className="font-semibold text-ink">{orderRef(row.original.id)}</p>
          <p className="text-[13px] text-muted-foreground">{dateTime(soldAt(row.original))}</p>
        </div>
      ),
    },
    {
      id: 'school',
      header: 'School',
      cell: ({ row }) => <span className="block max-w-[10rem] truncate font-medium text-ink" title={row.original.schoolName ?? ''}>{row.original.schoolName ?? 'A local buyer'}</span>,
    },
    {
      id: 'shipTo',
      header: 'Deliver to',
      hiddenByDefault: true,
      cell: ({ row }) => (
        <div className="max-w-[10rem]">
          <p className="truncate text-ink">{row.original.shipTo.name}</p>
          <p className="truncate text-[13px] text-muted-foreground">{row.original.shipTo.pincode}</p>
        </div>
      ),
    },
    {
      id: 'items',
      header: 'Items',
      cell: ({ row }) => {
        const first = row.original.lines[0];
        const more = row.original.lines.length - 1;
        return (
          <div className="max-w-[13rem]">
            <p className="truncate text-ink">{first ? `${first.quantity} × ${first.description}` : '-'}</p>
            <p className="text-[13px] text-muted-foreground">
              {units(row.original)} {units(row.original) === 1 ? 'unit' : 'units'}
              {more > 0 ? ` · ${more} more ${more === 1 ? 'line' : 'lines'}` : ''}
            </p>
          </div>
        );
      },
    },
    { id: 'total', header: 'Total', className: 'text-right', cell: ({ row }) => <span className="font-semibold text-ink tabular">{rupees(row.original.totalPaise)}</span> },
    { id: 'share', header: 'Your share', className: 'text-right', hiddenByDefault: true, cell: ({ row }) => <span className="tabular text-muted-foreground">{rupees(row.original.vendorLegPaise)}</span> },
    { id: 'escrow', header: 'Escrow', cell: ({ row }) => <EscrowPill state={row.original.escrowState} /> },
    { id: 'status', header: 'Status', enableHiding: false, cell: ({ row }) => <OrderPill status={row.original.status} /> },
    { id: 'action', header: 'Next', enableHiding: false, cell: ({ row }) => <MoveButton order={row.original} onMoved={moved} /> },
  ];

  const facets: Facet<OrdersPage>[] = [
    {
      name: 'status',
      title: 'Status',
      options: (['paid', 'placed', 'accepted', 'shipped', 'delivered', 'ready_for_pickup', 'collected', 'cancelled', 'refunded'] as const).map((v) => ({ value: v, label: v === 'placed' ? 'To accept, cash' : ORDER_LABEL[v] })),
      counts: (p) => p.counts['status'] ?? {},
    },
    {
      name: 'escrow',
      title: 'Escrow',
      options: (['held', 'released', 'settled', 'reversed', 'cash'] as const).map((v) => ({ value: v, label: ESCROW_LABEL[v] })),
      counts: (p) => p.counts['escrow'] ?? {},
    },
  ];

  return (
    <div data-view="orders">
      <PageHead title="Orders" body="Every order you have to fulfil. Accept, send and hand over from here." />
      {toast ? (
        <Alert tone="success" className="mb-5">
          {toast}
        </Alert>
      ) : null}
      <DataTable<VendorOrder, OrdersPage>
        id="orders"
        url="/api/vendor/orders"
        label="Orders"
        spec={ORDER_SPEC}
        columns={columns}
        rowId={(o) => o.id}
        facets={facets}
        dates
        searchPlaceholder="Search orders, names, pincodes"
        signInHref="/sign-in?reason=expired&next=/orders"
        onRow={(o) => setOpen(o)}
        above={(p) => (p ? <Summary page={p} /> : <SummarySkeleton />)}
        card={(o) => (
          <div className="grid gap-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-ink">
                  {orderRef(o.id)} <span className="font-normal text-muted-foreground">· {dateOnly(soldAt(o))}</span>
                </p>
                <p className="truncate text-[14px] text-muted-foreground">{o.schoolName ?? 'A local buyer'}</p>
              </div>
              <OrderPill status={o.status} />
            </div>
            <p className="truncate text-[14px] text-ink">
              {o.lines[0] ? `${o.lines[0].quantity} × ${o.lines[0].description}` : ''}
              {o.lines.length > 1 ? ` + ${o.lines.length - 1} more` : ''}
            </p>
            <div className="flex items-center justify-between gap-3">
              <p className="font-semibold text-ink tabular">
                {rupees(o.totalPaise)}
                {o.cash ? <span className="ml-1.5 text-[13px] font-medium text-muted-foreground">cash</span> : null}
              </p>
              <MoveButton order={o} onMoved={moved} />
            </div>
          </div>
        )}
        empty={{
          title: 'No orders yet',
          body: 'When someone orders from you, it lands here for you to accept.',
          view: (
            <div className="grid place-items-center gap-3 px-6 py-16 text-center" data-state="empty">
              <span className="grid size-14 place-items-center rounded-2xl bg-accent text-primary">
                <Inbox className="size-6" aria-hidden="true" />
              </span>
              <p className="text-lg font-semibold text-ink">No orders yet</p>
              <p className="max-w-sm text-[15px] text-muted-foreground">When someone orders from you, it lands here for you to accept.</p>
              <Button asChild variant="outline" size="sm">
                <a href="/catalogue">Check your catalogue</a>
              </Button>
            </div>
          ),
        }}
      />
      <OrderDetail order={open} open={open !== null} onOpenChange={(o) => (o ? null : setOpen(null))} onMoved={moved} />
    </div>
  );
}

function Summary({ page }: { page: OrdersPage }) {
  const tiles = [
    { label: 'To accept', value: page.summary.toAccept, Icon: Inbox, tone: 'bg-accent text-primary', href: '?status=paid' },
    { label: 'To prepare', value: page.summary.toShip, Icon: PackageCheck, tone: 'bg-[color-mix(in_oklab,var(--warning)_14%,white)] text-[color-mix(in_oklab,var(--warning)_78%,black)]', href: '?status=accepted' },
    page.summary.toCollect > 0
      ? { label: 'Ready to collect', value: page.summary.toCollect, Icon: KeyRound, tone: 'bg-[color-mix(in_oklab,var(--cover4-from)_10%,white)] text-cover4', href: '/counter' }
      : { label: 'In transit', value: page.summary.inTransit, Icon: Truck, tone: 'bg-[color-mix(in_oklab,var(--cover4-from)_10%,white)] text-cover4', href: '?status=shipped' },
  ];
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-part="summary">
      {tiles.map((t) => (
        <a key={t.label} href={t.href} className="flex items-center gap-3.5 rounded-card border bg-card p-4 shadow-soft transition-colors hover:border-primary/30">
          <span className={cn('grid size-11 place-items-center rounded-[13px]', t.tone)}>
            <t.Icon className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[13px] text-muted-foreground">{t.label}</p>
            <p className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-ink tabular">{t.value}</p>
          </div>
        </a>
      ))}
    </div>
  );
}

function SummarySkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-state="loading">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-[78px] rounded-card border bg-card shadow-soft" />
      ))}
    </div>
  );
}
