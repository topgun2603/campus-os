'use client';

/**
 * The counter (S4-PUB-33): what a shop owner has open on a phone beside the till.
 * Buyers waiting to collect come first, with the cash to take in large type; then
 * what still has to be set aside. One code to type, nothing to look up.
 */
import { useQueryClient } from '@tanstack/react-query';
import { Banknote, CheckCircle2, KeyRound, PackageCheck, ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import { postJson } from '../auth/client.ts';
import { Button } from '../ui/button.tsx';
import { Alert } from '../ui/form.tsx';
import { Spinner, useOnline } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { StateView, stateOf } from '../ui/states.tsx';
import type { VendorOrder } from '../vendor/model.ts';
import { counterOrders, orderRef, rupees, units } from '../vendor/model.ts';
import { errorKind, useOverview, useSignInOnExpiry } from './data.ts';
import { CallOffButton, HandOverButton } from './hand-over.tsx';
import { OrderPill, PageHead } from './parts.tsx';

function Amount({ order }: { order: VendorOrder }) {
  return order.cash ? (
    <p className="flex items-center gap-1.5 rounded-[12px] bg-[color-mix(in_oklab,var(--warning)_14%,white)] px-3 py-2 text-[15px] font-semibold text-[color-mix(in_oklab,var(--warning)_70%,black)]">
      <Banknote className="size-[18px] flex-none" aria-hidden="true" />
      Take {rupees(order.collectPaise ?? 0)} in cash
    </p>
  ) : (
    <p className="flex items-center gap-1.5 rounded-[12px] bg-accent px-3 py-2 text-[14px] font-medium text-accent-foreground">
      <CheckCircle2 className="size-[18px] flex-none" aria-hidden="true" />
      Paid online. Take no money.
    </p>
  );
}

function Items({ order }: { order: VendorOrder }) {
  return (
    <ul className="mt-2 grid gap-0.5 text-[14px] text-ink">
      {order.lines.slice(0, 4).map((l) => (
        <li key={`${l.skuCode}-${l.description}`} className="truncate">
          <span className="font-semibold tabular">{l.quantity} ×</span> {l.description}
        </li>
      ))}
      {order.lines.length > 4 ? <li className="text-muted-foreground">and {order.lines.length - 4} more</li> : null}
    </ul>
  );
}

function PrepareButton({ order, onMoved }: { order: VendorOrder; onMoved: (o: VendorOrder, done: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const to = order.status === 'accepted' ? 'ready_for_pickup' : 'accepted';
  const go = async () => {
    setBusy(true);
    setError(null);
    const r = await postJson<VendorOrder>(`/api/vendor/orders/${order.id}/status`, { to });
    setBusy(false);
    if (r.ok) onMoved(r.data, to === 'accepted' ? 'Accepted' : 'Ready to collect');
    else setError(r.error === 'offline' ? 'You are offline. Nothing was changed.' : r.error === 'conflict' ? 'This order cannot move now. Refresh the list, and check your account is approved.' : 'That did not go through. Try again.');
  };
  return (
    <div className="grid flex-1 gap-2">
      <Button className="w-full" variant={to === 'accepted' ? 'default' : 'outline'} onClick={() => void go()} disabled={busy} data-move={to}>
        {busy ? <Spinner /> : <PackageCheck aria-hidden="true" />}
        {to === 'accepted' ? 'Accept' : 'It is ready'}
      </Button>
      {error ? <Alert>{error}</Alert> : null}
    </div>
  );
}

function Card({ order, onMoved }: { order: VendorOrder; onMoved: (o: VendorOrder, done: string) => void }) {
  const ready = order.status === 'ready_for_pickup';
  return (
    <li className="rounded-card border bg-card p-4 shadow-soft" data-order={order.id} data-status={order.status}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[16px] font-semibold text-ink">{order.shipTo.name}</p>
          <p className="text-[13px] text-muted-foreground">
            {orderRef(order.id)} · {units(order)} {units(order) === 1 ? 'item' : 'items'}
          </p>
        </div>
        <OrderPill status={order.status} />
      </div>
      <Items order={order} />
      <div className="mt-3">
        <Amount order={order} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {ready ? (
          <div className="flex-1">
            <HandOverButton order={order} onMoved={onMoved} size="lg" full />
          </div>
        ) : (
          <PrepareButton order={order} onMoved={onMoved} />
        )}
        <CallOffButton order={order} onMoved={onMoved} />
      </div>
    </li>
  );
}

export function CounterApp() {
  const client = useQueryClient();
  const online = useOnline();
  const q = useOverview();
  useSignInOnExpiry(q.error);
  const [toast, setToast] = useState<string | null>(null);
  const moved = (o: VendorOrder, done: string) => {
    setToast(`${done}: ${orderRef(o.id)}, ${o.shipTo.name}.`);
    void client.invalidateQueries();
  };

  const head = <PageHead title="Counter" body="Buyers collecting from your shop. Ask for their code, and hand over." />;

  if (q.isError) {
    const kind = stateOf(errorKind(q.error, online));
    return (
      <div data-view="counter">
        {head}
        <div className="rounded-card border bg-card shadow-soft">
          <StateView kind={kind} onRetry={kind === 'forbidden' ? undefined : () => void q.refetch()} />
        </div>
      </div>
    );
  }
  if (!q.data) {
    return (
      <div data-view="counter" data-state="loading">
        {head}
        <div className="grid gap-3 lg:grid-cols-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-52 w-full rounded-card" />
          ))}
        </div>
      </div>
    );
  }
  if (q.data.orders === null) {
    return (
      <div data-view="counter">
        {head}
        <div className="rounded-card border bg-card shadow-soft">
          <StateView kind={stateOf(q.data.problems.orders)} onRetry={() => void q.refetch()} />
        </div>
      </div>
    );
  }

  const all = counterOrders(q.data.orders);
  const ready = all.filter((o) => o.status === 'ready_for_pickup');
  const preparing = all.filter((o) => o.status !== 'ready_for_pickup');

  return (
    <div data-view="counter">
      {head}
      {!online ? (
        <Alert tone="offline" className="mb-5">
          You are offline. Handing over needs a connection, so that a code can be checked.
        </Alert>
      ) : null}
      {toast ? (
        <Alert tone="success" className="mb-5">
          {toast}
        </Alert>
      ) : null}
      {all.length === 0 ? (
        <div className="grid place-items-center gap-3 rounded-card border bg-card px-6 py-14 text-center shadow-soft" data-state="empty">
          <span className="grid size-14 place-items-center rounded-2xl bg-accent text-primary">
            <KeyRound className="size-6" aria-hidden="true" />
          </span>
          <p className="text-lg font-semibold text-ink">Nobody is waiting to collect</p>
          <p className="max-w-sm text-[15px] text-muted-foreground">When a buyer chooses to collect from your shop, the order appears here for you to set aside.</p>
          <Button asChild variant="outline" size="sm">
            <a href="/shop">
              <ShoppingBag aria-hidden="true" />
              Check your shop details
            </a>
          </Button>
        </div>
      ) : (
        <div className="grid gap-7">
          {ready.length > 0 ? (
            <section aria-labelledby="counter-ready">
              <h2 id="counter-ready" className="mb-2.5 text-[16px] font-semibold text-ink">
                Ready to hand over <span className="font-normal text-muted-foreground tabular">{ready.length}</span>
              </h2>
              <ul className="grid gap-3 lg:grid-cols-2">
                {ready.map((o) => (
                  <Card key={o.id} order={o} onMoved={moved} />
                ))}
              </ul>
            </section>
          ) : null}
          {preparing.length > 0 ? (
            <section aria-labelledby="counter-preparing">
              <h2 id="counter-preparing" className="mb-2.5 text-[16px] font-semibold text-ink">
                To set aside <span className="font-normal text-muted-foreground tabular">{preparing.length}</span>
              </h2>
              <ul className="grid gap-3 lg:grid-cols-2">
                {preparing.map((o) => (
                  <Card key={o.id} order={o} onMoved={moved} />
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
