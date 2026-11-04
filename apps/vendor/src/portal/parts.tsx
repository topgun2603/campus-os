/**
 * The portal's shared pieces: status chips in one vocabulary, the page head,
 * the stat card, and the card frame every block sits in. Server-renderable.
 */
import { ArrowDownRight, ArrowUpRight, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { Badge, StatusDot } from '../ui/badge.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import type { EscrowState, KycState, OrderStatus } from '../vendor/model.ts';

type Tone = 'violet' | 'mint' | 'amber' | 'rose' | 'sky' | 'neutral';

export const KYC_LABEL: Record<KycState, string> = {
  draft: 'KYC draft',
  submitted: 'Submitted',
  under_review: 'In review',
  approved: 'Approved',
  rejected: 'Rejected',
  suspended: 'Suspended',
};
const KYC_TONE: Record<KycState, Tone> = {
  draft: 'amber',
  submitted: 'sky',
  under_review: 'violet',
  approved: 'mint',
  rejected: 'rose',
  suspended: 'rose',
};

export function KycPill({ state, small = false }: { state: KycState; small?: boolean }) {
  return (
    <Badge variant={KYC_TONE[state]} className={small ? 'px-2 py-0 text-[11px]' : undefined} data-kyc={state}>
      <StatusDot />
      {KYC_LABEL[state]}
    </Badge>
  );
}

export const ORDER_LABEL: Record<OrderStatus, string> = {
  pending_payment: 'Awaiting payment',
  placed: 'To accept',
  paid: 'To accept',
  accepted: 'To prepare',
  shipped: 'In transit',
  delivered: 'Delivered',
  ready_for_pickup: 'Ready to collect',
  collected: 'Collected',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};
const ORDER_TONE: Record<OrderStatus, Tone> = {
  pending_payment: 'neutral',
  placed: 'violet',
  paid: 'violet',
  accepted: 'amber',
  shipped: 'sky',
  delivered: 'mint',
  ready_for_pickup: 'sky',
  collected: 'mint',
  cancelled: 'neutral',
  refunded: 'rose',
};

export function OrderPill({ status }: { status: OrderStatus }) {
  return (
    <Badge variant={ORDER_TONE[status]} data-status={status}>
      <StatusDot />
      {ORDER_LABEL[status]}
    </Badge>
  );
}

export const ESCROW_LABEL: Record<EscrowState, string> = {
  awaiting_payment: 'Awaiting payment',
  held: 'Held in escrow',
  released: 'Released',
  settled: 'Settled',
  reversed: 'Reversed',
  cash: 'Cash order',
};
const ESCROW_TONE: Record<EscrowState, Tone> = {
  awaiting_payment: 'neutral',
  held: 'violet',
  released: 'sky',
  settled: 'mint',
  reversed: 'rose',
  cash: 'amber',
};

export function EscrowPill({ state }: { state: EscrowState }) {
  return (
    <Badge variant={ESCROW_TONE[state]} data-escrow={state}>
      <StatusDot />
      {ESCROW_LABEL[state]}
    </Badge>
  );
}

/** The chart colours per escrow state, in TypeScript because recharts takes values, not classes. */
export const ESCROW_COLOUR: Record<EscrowState, string> = {
  // Validated with the dataviz palette check: held, released, settled pass CVD
  // separation in that order; reversed is a deliberate grey (out of play) and
  // is always labelled with its amount beside it.
  awaiting_payment: '#C9CED8',
  held: '#5B2EE5',
  released: '#E0A030',
  settled: '#0E8F66',
  reversed: '#9AA3B5',
  cash: '#B45309',
};

export function PageHead({ title, body, actions, eyebrow }: { title: ReactNode; body?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow ? <div className="mb-2">{eyebrow}</div> : null}
        <h1 className="text-balance text-[26px] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[30px]">{title}</h1>
        {body ? <p className="mt-1.5 max-w-2xl text-pretty text-[15px] text-muted-foreground">{body}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn('min-w-0 rounded-card border bg-card shadow-soft', className)}>
      {title ? (
        <header className="flex items-start justify-between gap-3 px-5 pt-5 sm:px-6 sm:pt-6">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">{title}</h2>
            {description ? <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-none items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cn('p-5 sm:p-6', bodyClassName)}>{children}</div>
    </section>
  );
}

const STAT_TONE: Record<'violet' | 'mint' | 'amber' | 'sky', string> = {
  violet: 'from-primary to-deep text-white',
  mint: 'from-[#2EE59D] to-[#13B27A] text-cta-foreground',
  amber: 'from-[#F7B34A] to-[#D9822B] text-[#3A1F00]',
  sky: 'from-[#3B82F6] to-[#1D4ED8] text-white',
};

export function StatCard({
  label,
  value,
  note,
  Icon,
  tone,
  delta,
  footer,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  Icon: LucideIcon;
  tone: keyof typeof STAT_TONE;
  delta?: number | null;
  footer?: ReactNode;
}) {
  return (
    <div className="relative h-full min-w-0 overflow-hidden rounded-card border bg-card p-4 shadow-soft sm:p-5" data-stat={label}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium leading-snug text-muted-foreground">{label}</p>
        <span className={cn('grid size-8 sm:size-9 flex-none place-items-center rounded-[11px] bg-gradient-to-br shadow-soft', STAT_TONE[tone])}>
          <Icon className="size-[18px]" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-2 truncate text-[21px] font-semibold leading-none tracking-[-0.03em] text-ink tabular sm:text-[28px]">{value}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground sm:text-[13px]">
        {delta !== undefined && delta !== null ? (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[12px] font-semibold',
              delta >= 0 ? 'bg-highlight text-highlight-foreground' : 'bg-destructive/[0.08] text-destructive',
            )}
          >
            {delta >= 0 ? <ArrowUpRight className="size-3.5" aria-hidden="true" /> : <ArrowDownRight className="size-3.5" aria-hidden="true" />}
            {Math.abs(delta)}%
          </span>
        ) : null}
        {note}
      </div>
      {footer ? <div className="mt-4 border-t pt-3">{footer}</div> : null}
    </div>
  );
}

export function StatSkeleton() {
  return (
    <div className="rounded-card border bg-card p-5 shadow-soft" data-state="loading">
      <div className="flex items-start justify-between">
        <Skeleton className="h-3.5" width="45%" />
        <Skeleton className="size-9 rounded-[11px]" />
      </div>
      <Skeleton className="mt-3 h-7" width="60%" />
      <Skeleton className="mt-4 h-3" width="70%" />
    </div>
  );
}
