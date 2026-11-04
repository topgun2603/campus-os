'use client';

/**
 * Payouts (S4-PUB-28): what the seller is owed and has been paid, by escrow
 * state - held (paid, not yet shipped), released (shipped, in the next
 * settlement), settled (in the bank), reversed (refunded) - by school, and
 * leg by leg in a DataTable. Read-only: nothing here moves money.
 *
 * The payout account is shown as its last four digits only. Changing it is a
 * proposal that two platform operators act on (record the new linked
 * account, then a second person approves); until then the old one stays in
 * force, and the seller can withdraw the proposal.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Clock3, Landmark, Plus, RotateCcw, ShieldCheck, Undo2, Users } from 'lucide-react';
import { useState } from 'react';
import { postJson } from '../auth/client.ts';
import { DataTable, type Column, type Facet } from '../data/data-table.tsx';
import type { ListSpec } from '../data/list-state.ts';
import type { Page } from '../data/use-list.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Reveal, Spinner, useOnline } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { StateView, stateOf } from '../ui/states.tsx';
import type { BankChange, EscrowState, VendorOrder, VendorPayouts } from '../vendor/model.ts';
import { isAccountNumber, isIfsc, orderRef, rupees, upper } from '../vendor/model.ts';
import { errorKind, getJson, useSignInOnExpiry } from './data.ts';
import { ESCROW_COLOUR, ESCROW_LABEL, EscrowPill, PageHead, Panel, StatSkeleton } from './parts.tsx';

export const LEG_SPEC: ListSpec = {
  prefix: 'l.',
  pageSizes: [10, 25, 50],
  defaultPageSize: 10,
  defaultSort: { id: 'paid', desc: true },
  sorts: { paid: { asc: 'oldest', desc: 'newest' }, share: { asc: 'lowest', desc: 'highest' }, school: { asc: 'school', desc: 'school' } },
  filters: ['escrow', 'from', 'to'],
};

const STATES: { state: EscrowState; note: string }[] = [
  { state: 'held', note: 'Paid by families, waiting for you to ship' },
  { state: 'released', note: 'Shipped - in the next settlement' },
  { state: 'settled', note: 'In your bank account' },
  { state: 'reversed', note: 'Refunded to families' },
];

type PayoutsData = VendorPayouts & { orders: VendorOrder[] | null };

export function PayoutsApp() {
  const online = useOnline();
  const q = useQuery<PayoutsData, Error>({ queryKey: ['payouts'], queryFn: () => getJson<PayoutsData>('/api/vendor/payouts'), staleTime: 30_000 });
  useSignInOnExpiry(q.error);
  if (q.isPending) return <PayoutsSkeleton />;
  if (q.isError) {
    const kind = stateOf(errorKind(q.error, online));
    return (
      <div className="rounded-card border bg-card shadow-soft">
        <StateView kind={kind} onRetry={kind === 'forbidden' ? undefined : () => void q.refetch()} />
      </div>
    );
  }
  return <PayoutsView data={q.data} />;
}

export function PayoutsView({ data }: { data: PayoutsData }) {
  const total = (s: EscrowState) => data.totals.find((b) => b.escrowState === s);
  const all = STATES.reduce((n, s) => n + (total(s.state)?.vendorLegPaise ?? 0), 0);

  const columns: Column<VendorOrder>[] = [
    {
      id: 'paid',
      header: 'Order',
      enableHiding: false,
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-ink">{orderRef(row.original.id)}</p>
          <p className="text-[13px] text-muted-foreground">{row.original.paidAt ? new Date(row.original.paidAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</p>
        </div>
      ),
    },
    { id: 'school', header: 'School', cell: ({ row }) => <span className="text-ink">{row.original.schoolName ?? 'A local buyer'}</span> },
    { id: 'total', header: 'Order total', className: 'text-right', cell: ({ row }) => <span className="tabular text-muted-foreground">{rupees(row.original.totalPaise)}</span> },
    { id: 'fee', header: 'Commission + GST', className: 'text-right', cell: ({ row }) => <span className="tabular text-muted-foreground">- {rupees(row.original.platformLegPaise)}</span> },
    { id: 'share', header: 'Your share', className: 'text-right', enableHiding: false, cell: ({ row }) => <span className="font-semibold tabular text-ink">{rupees(row.original.vendorLegPaise)}</span> },
    { id: 'escrow', header: 'Escrow', enableHiding: false, cell: ({ row }) => <EscrowPill state={row.original.escrowState} /> },
  ];
  const facets: Facet<Page<VendorOrder> & { counts: Record<string, Record<string, number>> }>[] = [
    { name: 'escrow', title: 'Escrow', options: STATES.map((s) => ({ value: s.state, label: ESCROW_LABEL[s.state] })), counts: (p) => p.counts['escrow'] ?? {} },
  ];

  return (
    <div data-view="payouts">
      <PageHead title="Payouts" body="Your share of every order, as the payment aggregator settles it. Funds never rest with the platform." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Reveal>
          <Panel title="Your money, by escrow state" description="Across every school you sell to.">
            <p className="text-[34px] font-semibold tracking-[-0.03em] text-ink tabular">{rupees(all)}</p>
            <div className="mt-4 flex h-3 gap-[2px] overflow-hidden rounded-full bg-muted" role="img" aria-label="Your share by escrow state">
              {all > 0
                ? STATES.map(({ state }) => {
                    const v = total(state)?.vendorLegPaise ?? 0;
                    return v > 0 ? <span key={state} className="h-full" style={{ width: `${(v / all) * 100}%`, backgroundColor: ESCROW_COLOUR[state] }} /> : null;
                  })
                : null}
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {STATES.map(({ state, note }) => {
                const b = total(state);
                return (
                  <div key={state} className="rounded-[16px] border p-4" data-bucket={state}>
                    <div className="flex items-center gap-2">
                      <span className="size-2.5 rounded-full" style={{ backgroundColor: ESCROW_COLOUR[state] }} aria-hidden="true" />
                      <p className="text-[13px] font-semibold text-ink">{ESCROW_LABEL[state]}</p>
                      <span className="ml-auto text-[12px] text-muted-foreground">
                        {b?.orders ?? 0} {(b?.orders ?? 0) === 1 ? 'order' : 'orders'}
                      </span>
                    </div>
                    <p className="mt-2 text-[22px] font-semibold tracking-[-0.02em] text-ink tabular">{rupees(b?.vendorLegPaise ?? 0)}</p>
                    <p className="text-[13px] text-muted-foreground">{note}</p>
                  </div>
                );
              })}
            </div>
          </Panel>
        </Reveal>
        <Reveal delay={0.05}>
          <AccountCard payouts={data} />
        </Reveal>
      </div>

      {data.schools.length > 0 ? (
        <Reveal className="mt-4">
          <Panel title="By school" description="Your share at each school, by escrow state.">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {data.schools.map((s) => {
                const sum = s.buckets.reduce((n, b) => n + b.vendorLegPaise, 0);
                return (
                  <div key={s.schoolId} className="rounded-[16px] border p-4" data-school={s.schoolId}>
                    <div className="flex items-center justify-between gap-3">
                      <p className="truncate font-semibold text-ink">{s.schoolName ?? 'A local buyer'}</p>
                      <p className="font-semibold text-ink tabular">{rupees(sum)}</p>
                    </div>
                    <div className="mt-3 flex h-2 gap-[2px] overflow-hidden rounded-full bg-muted">
                      {STATES.map(({ state }) => {
                        const v = s.buckets.find((b) => b.escrowState === state)?.vendorLegPaise ?? 0;
                        return v > 0 && sum > 0 ? <span key={state} style={{ width: `${(v / sum) * 100}%`, backgroundColor: ESCROW_COLOUR[state] }} /> : null;
                      })}
                    </div>
                    <dl className="mt-3 grid gap-y-1 text-[13px]">
                      {STATES.map(({ state }) => (
                        <div key={state} className="flex justify-between gap-2">
                          <dt className="text-muted-foreground">{ESCROW_LABEL[state]}</dt>
                          <dd className="tabular text-ink">{rupees(s.buckets.find((b) => b.escrowState === state)?.vendorLegPaise ?? 0)}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                );
              })}
            </div>
          </Panel>
        </Reveal>
      ) : null}

      <div className="mt-8">
        <h2 className="mb-4 text-[18px] font-semibold tracking-[-0.02em] text-ink">Payout legs</h2>
        <DataTable<VendorOrder, Page<VendorOrder> & { counts: Record<string, Record<string, number>> }>
          id="payout-legs"
          url="/api/vendor/payouts/legs"
          label="Payout legs"
          spec={LEG_SPEC}
          columns={columns}
          rowId={(o) => o.id}
          facets={facets}
          dates
          searchPlaceholder="Search order or school"
          signInHref="/sign-in?reason=expired&next=/payouts"
          card={(o) => (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-ink">{orderRef(o.id)}</p>
                <p className="truncate text-[13px] text-muted-foreground">{o.schoolName ?? 'A local buyer'}</p>
              </div>
              <div className="text-right">
                <p className="font-semibold tabular text-ink">{rupees(o.vendorLegPaise)}</p>
                <EscrowPill state={o.escrowState} />
              </div>
            </div>
          )}
          empty={{ title: 'No payouts yet', body: 'Each paid order adds a leg here: held while you prepare it, released when it ships, settled when it reaches your bank.' }}
        />
      </div>
    </div>
  );
}

function AccountCard({ payouts }: { payouts: VendorPayouts }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const a = payouts.account;
  const pending = payouts.pendingBankChange;

  const withdraw = async () => {
    setBusy(true);
    setError(null);
    const r = await postJson<BankChange>('/api/vendor/bank-change/withdraw', {});
    setBusy(false);
    if (r.ok) void client.invalidateQueries({ queryKey: ['payouts'] });
    else setError(r.error === 'notFound' ? 'Nothing is pending any more - it may have just been decided.' : 'That did not go through. Try again.');
  };

  return (
    <section className="h-full overflow-hidden rounded-card border bg-card shadow-soft" data-part="account">
      <div className="band relative overflow-hidden p-5 text-white sm:p-6">
        <div className="dots pointer-events-none absolute inset-0 text-white/40 [mask-image:radial-gradient(60%_90%_at_100%_0%,black,transparent)]" />
        <div className="relative flex items-center justify-between">
          <p className="text-[13px] font-medium text-white/70">Payout account</p>
          <Landmark className="size-5 text-cta" aria-hidden="true" />
        </div>
        <p className="relative mt-5 font-mono text-[22px] tracking-[0.18em]">•••• •••• {a.bankAccountLast4 ?? '----'}</p>
        <div className="relative mt-4 flex items-end justify-between gap-3 text-[13px]">
          <div className="min-w-0">
            <p className="text-white/55">Holder</p>
            <p className="truncate font-semibold">{a.bankAccountHolder ?? 'Not given yet'}</p>
          </div>
          <div className="text-right">
            <p className="text-white/55">IFSC</p>
            <p className="font-mono font-semibold">{a.bankIfsc ?? '-'}</p>
          </div>
        </div>
      </div>
      <div className="grid gap-4 p-5 sm:p-6">
        <p className="flex items-center gap-2 text-[14px] text-ink">
          {a.linkedAccountRecorded ? <BadgeCheck className="size-4 text-highlight-foreground" aria-hidden="true" /> : <Clock3 className="size-4 text-muted-foreground" aria-hidden="true" />}
          {a.linkedAccountRecorded ? 'Linked with the payment aggregator' : 'Being linked by our team'}
        </p>
        {error ? <Alert>{error}</Alert> : null}
        {pending ? (
          <div className="rounded-[16px] border border-dashed bg-muted/50 p-4" data-part="pending-change">
            <p className="flex items-center gap-2 text-[14px] font-semibold text-ink">
              <Users className="size-4 text-primary" aria-hidden="true" /> Change waiting on two approvals
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              To {pending.bankAccountHolder} · {pending.bankIfsc} · ••{pending.bankAccountLast4}. Proposed {new Date(pending.proposedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, lapses{' '}
              {new Date(pending.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.
              {pending.routeRecordedByLabel ? ` Linked account recorded by ${pending.routeRecordedByLabel}.` : ''}
            </p>
            <p className="mt-2 text-[13px] text-muted-foreground">Until it is approved, payouts keep going to ••{a.bankAccountLast4}.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void withdraw()} disabled={busy}>
              {busy ? <Spinner /> : <Undo2 aria-hidden="true" />} Withdraw the change
            </Button>
          </div>
        ) : (
          <Button variant="outline" onClick={() => setOpen(true)} data-action="change-bank">
            <Plus aria-hidden="true" /> Change bank account
          </Button>
        )}
        <p className="flex items-start gap-2 text-[13px] text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" />A new account takes over only after two of our operators act on it, so a stolen password can never redirect your money.
        </p>
      </div>
      <BankChangeDialog open={open} onOpenChange={setOpen} onDone={() => void client.invalidateQueries({ queryKey: ['payouts'] })} />
    </section>
  );
}

function BankChangeDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [holder, setHolder] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [account, setAccount] = useState('');
  const [again, setAgain] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problems = {
    holder: holder.trim() ? null : 'Enter the account holder’s name.',
    ifsc: isIfsc(ifsc) ? null : 'An IFSC is 11 characters, like ICIC0004321.',
    account: isAccountNumber(account) ? null : 'An account number is 9 to 18 digits.',
    again: account === again ? null : 'The two numbers do not match.',
  };
  const submit = async () => {
    setTried(true);
    if (Object.values(problems).some(Boolean)) return;
    setBusy(true);
    setError(null);
    const r = await postJson('/api/vendor/bank-change', { bankAccountHolder: holder.trim(), bankIfsc: ifsc, bankAccountNumber: account });
    setBusy(false);
    if (r.ok) {
      onOpenChange(false);
      setHolder('');
      setIfsc('');
      setAccount('');
      setAgain('');
      setTried(false);
      onDone();
    } else
      setError(
        r.error === 'conflict'
          ? 'That is already your payout account, or your KYC is not approved yet - a bank change needs an approved seller.'
          : r.error === 'offline'
            ? 'You are offline. Nothing was sent.'
            : 'That did not go through. Try again in a moment.',
      );
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Change your payout account"
      description="Our team records the new account with the payment aggregator, and a second operator approves. It lapses after seven days if nobody acts."
      closeLabel="Close"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Spinner /> : <RotateCcw aria-hidden="true" />}
            Propose the change
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        {error ? <Alert>{error}</Alert> : null}
        <Field id="bc-holder" label="Account holder name" error={tried ? problems.holder : null}>
          <Input id="bc-holder" value={holder} onChange={(e) => setHolder(e.target.value)} />
        </Field>
        <Field id="bc-ifsc" label="IFSC" error={tried ? problems.ifsc : null}>
          <Input id="bc-ifsc" value={ifsc} maxLength={11} onChange={(e) => setIfsc(upper(e.target.value).slice(0, 11))} className="font-mono uppercase" />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="bc-account" label="Account number" error={tried ? problems.account : null}>
            <Input id="bc-account" type="password" inputMode="numeric" value={account} onChange={(e) => setAccount(e.target.value.replace(/\D/g, '').slice(0, 18))} className="font-mono" />
          </Field>
          <Field id="bc-again" label="Account number, again" error={tried ? problems.again : null}>
            <Input id="bc-again" inputMode="numeric" value={again} onPaste={(e) => e.preventDefault()} onChange={(e) => setAgain(e.target.value.replace(/\D/g, '').slice(0, 18))} className="font-mono" />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

export function PayoutsSkeleton() {
  return (
    <div data-view="payouts" data-state="loading" aria-busy="true">
      <div className="mb-8 grid gap-2.5">
        <Skeleton className="h-8" width={160} />
        <Skeleton className="h-4" width="50%" />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="grid gap-3 rounded-card border bg-card p-6 shadow-soft sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <StatSkeleton key={i} />
          ))}
        </div>
        <Skeleton className="h-[320px] rounded-card" />
      </div>
    </div>
  );
}
