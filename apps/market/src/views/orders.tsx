/**
 * The buyer's orders and one order in full, with the moment it is placed:
 * the warm-ink band, the check drawing itself, and what happens next.
 */
import { ArrowRight, Banknote, Building2, FileText, MapPin, Navigation, Package, ShieldCheck, Store, Truck } from 'lucide-react';
import Image from 'next/image';
import type { Buyer, Order, OrderPart, OrderStatus } from '../market-api.ts';
import { ESCROW_LABEL, STATUS_LABEL } from '../labels.ts';
import { formatINR, gstLabel, feeLabel } from '../cart.ts';
import { directionsUrl, hoursRange } from '../geo.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { FadeIn, StaggerGrid, StaggerItem, SuccessBurst } from '../ui/motion.tsx';
import { Eyebrow, PageWrap, SellerMark, StateView } from '../ui/parts.tsx';
import { PayPanel } from '../checkout/pay-panel.tsx';

const DATE = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const DAY = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' });

const TONE: Partial<Record<OrderStatus, string>> = {
  delivered: 'bg-secondary text-secondary-foreground',
  shipped: 'bg-accent text-accent-foreground',
  quote_requested: 'bg-highlight text-highlight-foreground',
  cancelled: 'bg-muted text-muted-foreground',
};

export function StatusPill({ status }: { status: OrderStatus }) {
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-semibold', TONE[status] ?? 'bg-ink text-white')}>{STATUS_LABEL[status]}</span>;
}

/** The steps a part walks: how it starts depends on how it was paid, how it ends on how it reaches the buyer. */
function flowOf(part: OrderPart): OrderStatus[] {
  const start: OrderStatus = part.cash ? 'placed' : 'paid';
  return part.fulfilment === 'pickup' ? [start, 'accepted', 'ready_for_pickup', 'collected'] : [start, 'accepted', 'shipped', 'delivered'];
}

function Track({ part }: { part: OrderPart }) {
  if (part.status === 'quote_requested') return null;
  const flow = flowOf(part);
  const at = flow.indexOf(part.status);
  return (
    <ol className="mt-5 grid grid-cols-4 gap-2" aria-label="Progress">
      {flow.map((s, i) => (
        <li key={s} className="min-w-0">
          <span className={cn('block h-1.5 rounded-full', i <= at ? 'bg-foreground' : 'bg-border')} />
          <span className={cn('mt-2 block truncate text-[12px]', i <= at ? 'font-medium text-foreground' : 'text-muted-foreground')}>{STATUS_LABEL[s].replace(' by seller', '')}</span>
        </li>
      ))}
    </ol>
  );
}

export function OrdersList({ orders, buyer }: { orders: Order[]; buyer: Buyer }) {
  return (
    <PageWrap className="py-10 sm:py-14">
      {buyer.kind === 'shopper' ? null : <Eyebrow>{buyer.kind === 'school' ? buyer.school.name : `${buyer.school.name} store`}</Eyebrow>}
      <h1 className="display mt-3 text-[28px] leading-tight sm:text-[34px]">
        {buyer.kind === 'school' ? (
          <>
            Orders <span>and quotes.</span>
          </>
        ) : (
          <>
            Your <span>orders.</span>
          </>
        )}
      </h1>
      {orders.length === 0 ? (
        <StateView kind="empty" title="No orders yet" body="When you place an order it appears here, with every parcel tracked from the seller to you." action={{ href: '/search', label: 'Start shopping' }} />
      ) : (
        <StaggerGrid as="ul" className="mt-10 space-y-4">
          {orders.map((o) => {
            const thumbs = o.parts.flatMap((p) => p.lines).slice(0, 4);
            return (
              <StaggerItem key={o.id}>
                <a href={`/orders/${o.id}`} className="group grid gap-5 rounded-card border bg-card p-5 shadow-soft hover:border-foreground/25 sm:grid-cols-[auto_1fr_auto] sm:items-center sm:p-6">
                  <span className="flex -space-x-3">
                    {thumbs.map((l, i) => (
                      <span key={`${l.skuCode}-${i}`} className="relative size-14 overflow-hidden rounded-xl bg-mat ring-2 ring-card">
                        <Image src={l.image.src} alt="" fill sizes="56px" className="object-cover" />
                      </span>
                    ))}
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[16px] font-semibold tabular-nums">{o.number}</span>
                      <StatusPill status={o.status} />
                    </span>
                    <span className="mt-1 block truncate text-[13.5px] text-muted-foreground">
                      {DATE.format(new Date(o.placedAt))} · {o.parts.length} {o.parts.length === 1 ? 'seller' : 'sellers'}
                      {o.poNumber ? ` · PO ${o.poNumber}` : ''}
                      {o.forChild ? ` · for ${o.forChild.name.split(' ')[0]}` : ''}
                    </span>
                  </span>
                  <span className="flex items-center justify-between gap-4 sm:justify-end">
                    <span className="text-[18px] font-semibold tabular-nums">{formatINR(o.totalPaise)}</span>
                    <ArrowRight className="size-5 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
                  </span>
                </a>
              </StaggerItem>
            );
          })}
        </StaggerGrid>
      )}
    </PageWrap>
  );
}

/** What a buyer shows at the counter, and how to get there. */
function PickupCard({ part }: { part: OrderPart }) {
  const p = part.pickup;
  if (!p) return null;
  return (
    <div className="mt-5 grid gap-3 rounded-2xl bg-accent p-4 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-5">
      <div>
        {part.status === 'pending_payment' ? (
          // A code to hand over an order nobody has paid for would only mislead: the shop cannot take it yet.
          <p className="text-[13.5px] font-semibold text-accent-foreground">Your collection code appears once you have paid.</p>
        ) : (
          <>
            <p className="text-[12px] font-semibold text-accent-foreground">Show this code at the counter</p>
            <p className="text-[30px] font-extrabold tabular-nums leading-tight tracking-[0.08em]" data-pickup-code>
              {p.code}
            </p>
          </>
        )}
      </div>
      <div className="min-w-0 text-[13.5px]">
        <p className="flex items-start gap-1.5 font-medium">
          <MapPin className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> {p.address}
        </p>
        <p className="mt-0.5 text-muted-foreground">
          Open {hoursRange(p.hours)} · ready in about {p.readyMinutes >= 120 ? `${Math.round(p.readyMinutes / 60)} hours` : `${p.readyMinutes} minutes`}
        </p>
        <a href={directionsUrl(p)} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-input bg-card px-2.5 py-1.5 text-[12.5px] font-semibold hover:border-foreground/40">
          <Navigation className="size-3.5" aria-hidden="true" /> Directions
        </a>
      </div>
    </div>
  );
}

function Placed({ order }: { order: Order }) {
  const cash = order.parts.every((p) => p.cash);
  const collecting = order.parts.filter((p) => p.pickup).length;
  const held = order.parts.reduce((n, p) => n + (p.escrowState === 'held' ? p.totalPaise : 0), 0);
  const firstBy = order.parts.map((p) => p.expectedBy).filter((d): d is string => Boolean(d)).sort()[0];
  return (
    <section className="band relative overflow-hidden">
      <PageWrap className="flex flex-col items-center py-14 text-center sm:py-20">
        <SuccessBurst />
        <FadeIn delay={0.35}>
          <Eyebrow onDark className="mt-6">
            {order.number}
          </Eyebrow>
        </FadeIn>
        <FadeIn delay={0.45}>
          <h1 className="display mt-3 text-[28px] leading-tight sm:text-[34px] text-white sm:text-[72px]">
            {order.isQuote ? (
              <>
                Quote <span className="text-cta">requested.</span>
              </>
            ) : (
              <>
                Order <span className="text-cta">{order.status === 'cancelled' ? 'cancelled.' : order.status === 'refunded' ? 'refunded.' : order.status === 'pending_payment' ? 'raised.' : 'placed.'}</span>
              </>
            )}
          </h1>
        </FadeIn>
        <FadeIn delay={0.55}>
          <p className="mx-auto mt-4 max-w-xl text-[16px] leading-relaxed text-white/75">
            {order.status === 'cancelled'
              ? 'Nothing is owed on this order, and its stock has gone back on sale.'
              : order.status === 'refunded'
              ? 'Nobody collected this order, so your money is going back the way you paid.'
              : cash
              ? `Nothing to pay now. Keep ${formatINR(order.totalPaise)} ready for when it reaches you.`
              : collecting === order.parts.length && !order.isQuote && order.status !== 'pending_payment'
              ? 'Paid. Show your code at the shop to collect it.'
              : order.status === 'pending_payment' && order.paymentMethod === 'online'
              ? `Your order is saved and its stock is held for you. The ${order.parts.length === 1 ? 'seller sees' : `${order.parts.length} sellers see`} it once you have paid ${formatINR(order.totalPaise)} into escrow.`
              : order.status === 'pending_payment'
              ? `We have sent ${order.parts.length === 1 ? 'the seller' : `all ${order.parts.length} sellers`} your PO and a proforma invoice for ${formatINR(order.totalPaise)}. Once your NEFT lands it is held in escrow, and they dispatch the same day.`
              : order.isQuote
              ? `${order.parts.length === 1 ? order.parts[0]!.seller.name : `${order.parts.length} sellers`} will reply with a price within two working days. Nothing has been charged.`
              : `${formatINR(held)} is held in escrow. Each seller is paid only once your parcel is on its way${firstBy ? `; the first should arrive by ${DAY.format(new Date(firstBy))}` : ''}.`}
          </p>
        </FadeIn>
        <FadeIn delay={0.65} className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild variant="cta" size="lg">
            <a href="#details">
              See the details <ArrowRight aria-hidden="true" />
            </a>
          </Button>
          <Button asChild variant="onBand" size="lg">
            <a href="/">Keep shopping</a>
          </Button>
        </FadeIn>
      </PageWrap>
    </section>
  );
}

export function OrderView({ order, placed }: { order: Order; placed: boolean }) {
  return (
    <>
      {placed ? <Placed order={order} /> : null}
      <PageWrap className="py-10 sm:py-14" >
        <div id="details" className="scroll-mt-40">
          <nav aria-label="Breadcrumb" className="text-[13px] text-muted-foreground">
            <a href="/orders" className="hover:text-foreground">
              Orders
            </a>
            <span className="mx-2" aria-hidden="true">
              /
            </span>
            <span className="text-foreground">{order.number}</span>
          </nav>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="display text-[28px] leading-tight sm:text-[34px]">{order.isQuote ? 'Quote request' : 'Order'} {order.number}</h2>
              <p className="mt-2 text-[14px] text-muted-foreground">
                Placed {DATE.format(new Date(order.placedAt))} · {order.paymentMethod}
              </p>
            </div>
            <StatusPill status={order.status} />
          </div>
          {order.status === 'pending_payment' && order.paymentMethod === 'online' ? (
            <div className="mt-6">
              <PayPanel orderId={order.id} totalPaise={order.totalPaise} buyerName={order.number} />
            </div>
          ) : null}
        </div>
        <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-5">
            {order.parts.map((p) => (
              <article key={p.id} className="rounded-card border bg-card p-5 shadow-soft sm:p-6">
                <header className="flex flex-wrap items-center gap-3">
                  <SellerMark seller={p.seller} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold">{p.seller.name}</p>
                    <p className="text-[12.5px] text-muted-foreground">
                      GSTIN {p.supplierGstinMasked} · {p.supplyType === 'intra_state' ? 'CGST + SGST' : 'IGST'}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[12px] font-medium">
                    {p.cash ? <Banknote className="size-3.5 text-primary" aria-hidden="true" /> : <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />} {p.status === 'cancelled' ? 'Cancelled' : p.status === 'refunded' ? 'Refunded' : ESCROW_LABEL[p.escrowState as keyof typeof ESCROW_LABEL]}
                  </span>
                </header>
                {p.status === 'cancelled' ? (
                  <p className="mt-4 rounded-xl bg-muted px-3.5 py-2.5 text-[14px] leading-snug" data-part="cancelled-why">
                    {p.statusReason ?? 'This order was called off.'}
                  </p>
                ) : p.status === 'refunded' ? (
                  <p className="mt-4 rounded-xl bg-muted px-3.5 py-2.5 text-[14px] leading-snug" data-part="refunded-why">
                    {p.statusReason ?? 'This order was refunded.'} {formatINR(p.totalPaise + p.feePaise + p.feeGstPaise)}, with the platform fee, is going back the way you paid. Your bank can take up to 7 working days.
                  </p>
                ) : (
                  <Track part={p} />
                )}
                <PickupCard part={p} />
                <ul className="mt-5 divide-y border-t">
                  {p.lines.map((l, i) => (
                    <li key={`${l.skuCode}-${i}`} className="flex gap-4 py-4">
                      <a href={l.slug === 'print' ? '/print' : `/p/${l.slug}`} className="relative size-16 flex-none overflow-hidden rounded-xl bg-mat">
                        <Image src={l.image.src} alt={l.image.alt} fill sizes="64px" className="object-cover" />
                      </a>
                      <div className="min-w-0 flex-1">
                        <a href={l.slug === 'print' ? '/print' : `/p/${l.slug}`} className="text-[14.5px] font-medium hover:underline">
                          {l.description}
                        </a>
                        <p className="text-[12.5px] text-muted-foreground">
                          {l.variantLabel ? `${l.variantLabel} · ` : ''}{l.slug === 'print' ? `SAC ${l.hsn}` : `SKU ${l.skuCode} · HSN ${l.hsn}`}
                        </p>
                        <p className="mt-1 text-[12.5px] tabular-nums text-muted-foreground">
                          {l.quantity} × {formatINR(l.totalPaise / l.quantity)} incl. {gstLabel(l.gstRateBp)} GST
                        </p>
                        {l.slug === 'print' ? (
                          <p className="mt-1 text-[12.5px] text-muted-foreground">{p.status === 'cancelled' ? 'The shop cannot open your file, and it is being deleted.' : p.escrowState === 'awaiting_payment' ? 'The shop can open your file once you have paid.' : `Paid, so ${p.seller.name} can now open your file. Nobody else can.`}</p>
                        ) : null}
                      </div>
                      <p className="text-[14.5px] font-semibold tabular-nums">{formatINR(l.totalPaise)}</p>
                    </li>
                  ))}
                </ul>
                <footer className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-[13px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    {p.fulfilment === 'pickup' ? <Store className="size-4" aria-hidden="true" /> : <Truck className="size-4" aria-hidden="true" />}
                    {p.fulfilment === 'pickup' ? 'You collect this from the shop' : p.expectedBy ? `Expected by ${DAY.format(new Date(p.expectedBy))}` : order.isQuote ? 'Delivery date with the quote' : 'The seller confirms the delivery date'}
                  </span>
                  <span>
                    {p.deliveryPaise ? `Delivery ${formatINR(p.deliveryPaise)} · ` : ''}
                    <span className="font-semibold text-foreground tabular-nums">{formatINR(p.totalPaise)}</span>
                  </span>
                </footer>
              </article>
            ))}
          </div>
          <aside className="space-y-5 lg:sticky lg:top-[132px] lg:self-start">
            <div className="rounded-card border bg-card p-5 shadow-soft">
              <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em]">{order.parts.every((x) => x.pickup) ? 'Contact' : order.buyerKind === 'school' ? 'Deliver to campus' : 'Delivery'}</h3>
              <p className="mt-3 flex gap-2.5 text-[14px]">
                {order.shipTo.campusName ? <Building2 className="mt-0.5 size-4 flex-none text-muted-foreground" aria-hidden="true" /> : <Package className="mt-0.5 size-4 flex-none text-muted-foreground" aria-hidden="true" />}
                <span>
                  {order.shipTo.campusName ?? order.shipTo.name}
                  <span className="block text-muted-foreground">
                    {order.shipTo.address} {order.shipTo.pincode}
                  </span>
                  <span className="block text-muted-foreground">
                    {order.shipTo.name}, {order.shipTo.phone}
                  </span>
                </span>
              </p>
              {order.forChild ? <p className="mt-3 border-t pt-3 text-[14px]">For {order.forChild.name}, {order.forChild.className}</p> : null}
              {order.poNumber ? (
                <p className="mt-3 flex gap-2.5 border-t pt-3 text-[14px]">
                  <FileText className="mt-0.5 size-4 flex-none text-muted-foreground" aria-hidden="true" />
                  <span>
                    PO {order.poNumber}
                    <span className="block text-muted-foreground">GSTIN {order.buyerGstin}</span>
                  </span>
                </p>
              ) : null}
            </div>
            <dl className="space-y-2 rounded-card border bg-card p-5 text-[14px] shadow-soft">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Taxable value</dt>
                <dd className="tabular-nums">{formatINR(order.taxablePaise)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">GST</dt>
                <dd className="tabular-nums">{formatINR(order.gstPaise)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Delivery</dt>
                <dd className="tabular-nums">{order.deliveryPaise ? formatINR(order.deliveryPaise) : 'Free'}</dd>
              </div>
              {order.feePaise > 0 ? (
                <>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Platform fee ({feeLabel({ rateBp: order.feeRateBp })})</dt>
                    <dd className="tabular-nums">{formatINR(order.feePaise)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">GST on the fee</dt>
                    <dd className="tabular-nums">{formatINR(order.feeGstPaise)}</dd>
                  </div>
                </>
              ) : null}
              <div className="flex items-baseline justify-between border-t pt-3">
                <dt className="font-semibold">{order.isQuote ? 'Estimate' : 'Total'}</dt>
                <dd className="text-[22px] font-semibold tabular-nums">{formatINR(order.totalPaise)}</dd>
              </div>
            </dl>
          </aside>
        </div>
      </PageWrap>
    </>
  );
}
