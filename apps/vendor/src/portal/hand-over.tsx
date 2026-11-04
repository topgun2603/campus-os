'use client';

/**
 * Handing an order over at the counter, and calling off a cash order. The shop
 * types the code the buyer shows; the API alone holds the right answer, and locks
 * the order after too many wrong ones.
 */
import { KeyRound, XCircle } from 'lucide-react';
import { useState } from 'react';
import { postJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert, CheckboxField, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Spinner } from '../ui/motion.tsx';
import { OtpInput } from '../ui/otp-input.tsx';
import type { VendorOrder } from '../vendor/model.ts';
import { canCallOff, orderRef, rupees } from '../vendor/model.ts';

export function HandOverButton({ order, onMoved, size = 'xs', full = false }: { order: VendorOrder; onMoved: (o: VendorOrder, done: string) => void; size?: 'xs' | 'default' | 'lg'; full?: boolean }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [cashIn, setCashIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cash = order.cash === true;
  const ready = code.length === 6 && (!cash || cashIn);

  const go = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const r = await postJson<VendorOrder>(`/api/vendor/orders/${order.id}/status`, { to: 'collected', code });
    setBusy(false);
    if (r.ok) {
      setOpen(false);
      setCode('');
      setCashIn(false);
      onMoved(r.data, 'Handed over');
      return;
    }
    setCode('');
    setError(
      r.error === 'conflict'
        ? 'Too many wrong codes, so this order is locked for 15 minutes. If the order has already moved on, refresh the list.'
        : r.error === 'offline'
          ? 'You are offline. Nothing was changed.'
          : r.error === 'fields' || r.error === 'invalid'
            ? 'That is not the code for this order. Ask the buyer to show it again.'
            : 'That did not go through. Nothing was changed. Try again.',
    );
  };

  return (
    <span className={full ? 'block' : 'contents'} onClick={(e) => e.stopPropagation()}>
      <Button size={size} className={full ? 'w-full' : undefined} onClick={() => setOpen(true)} data-move="collected">
        <KeyRound aria-hidden="true" />
        Hand over
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Hand over this order"
        description={`${orderRef(order.id)} · ${order.shipTo.name}`}
        closeLabel="Close"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Not yet
            </Button>
            <Button onClick={() => void go()} disabled={busy || !ready} data-action="confirm-hand-over">
              {busy ? <Spinner /> : <KeyRound aria-hidden="true" />}
              Hand over
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <ul className="grid gap-1 text-[14px] text-ink">
            {order.lines.map((l) => (
              <li key={`${l.skuCode}-${l.description}`} className="flex gap-2">
                <span className="font-semibold tabular">{l.quantity} ×</span> {l.description}
              </li>
            ))}
          </ul>
          <div>
            <p className="mb-2 text-[14px] font-medium text-ink">Code the buyer shows you</p>
            <OtpInput id="hand-over-code" label="Code the buyer shows you" value={code} onChange={setCode} invalid={error !== null} disabled={busy} autoFocus />
          </div>
          {cash ? (
            <CheckboxField id="hand-over-cash" checked={cashIn} onChange={setCashIn}>
              <span className="block text-[15px] font-semibold text-ink">I have received {rupees(order.collectPaise ?? 0)} in cash</span>
              <span className="block text-[13px] text-muted-foreground">Handing over records what you owe the platform on this order.</span>
            </CheckboxField>
          ) : (
            <p className="text-[13.5px] text-muted-foreground">Paid online. Take no money. Your share is released when you hand over.</p>
          )}
          {error ? <Alert>{error}</Alert> : null}
        </div>
      </Dialog>
    </span>
  );
}

const REASONS = ['Refused at the door', 'Never collected', 'Out of stock'];

export function CallOffButton({ order, onMoved, size = 'xs' }: { order: VendorOrder; onMoved: (o: VendorOrder, done: string) => void; size?: 'xs' | 'default' }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!canCallOff(order)) return null;

  const go = async () => {
    setBusy(true);
    setError(null);
    const r = await postJson<VendorOrder>(`/api/vendor/orders/${order.id}/status`, { to: 'cancelled', reason });
    setBusy(false);
    if (r.ok) {
      setOpen(false);
      onMoved(r.data, 'Called off');
    } else setError(r.error === 'offline' ? 'You are offline. Nothing was changed.' : r.error === 'conflict' ? 'This order has already moved on. Refresh the list.' : 'That did not go through. Nothing was changed. Try again.');
  };

  return (
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <Button size={size} variant="ghost" onClick={() => setOpen(true)} data-move="cancelled">
        <XCircle aria-hidden="true" />
        Call off
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Call off this order?"
        description={`${orderRef(order.id)} · ${order.shipTo.name}`}
        closeLabel="Close"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Keep it
            </Button>
            <Button variant="danger" onClick={() => void go()} disabled={busy || !reason.trim()} data-action="confirm-call-off">
              {busy ? <Spinner /> : <XCircle aria-hidden="true" />}
              Call off
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          <p className="text-[15px] text-muted-foreground">No money has moved. The stock goes back on sale, and you owe nothing on this order.</p>
          <div className="flex flex-wrap gap-2">
            {REASONS.map((r) => (
              <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)} className={cn('min-h-10 rounded-[12px] border px-3 py-1.5 text-[14px] font-medium', reason === r ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-ink hover:border-primary/40')}>
                {r}
              </button>
            ))}
          </div>
          <Field id="call-off-reason" label="Reason">
            <Input id="call-off-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {error ? <Alert>{error}</Alert> : null}
        </div>
      </Dialog>
    </span>
  );
}
