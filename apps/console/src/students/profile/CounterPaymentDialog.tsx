import { Printer } from 'lucide-react';
import { useState } from 'react';
import { Button, Field, FilterPills, Input, Textarea } from '../../ui/index.js';
import { FormDialog } from '../../ui/form-dialog.js';
import { useStrings } from '../../i18n/context.js';
import type { Strings } from '../../i18n/strings.js';
import { rupees } from '../../money.js';
import { FeeWriteError } from './profile.source.js';
import type { CounterPayment, ProfileSource, RecordCounterPayment } from './profile.source.js';

/**
 * Money taken at the counter (S4-WEB-150), and a cheque the bank returned.
 *
 * The dialog asks only for what the method needs: a cheque its number and
 * bank, a transfer its UTR. The screen checks what it can before sending, and
 * shows the API's own sentence for anything the API refuses. One idempotency
 * key per opening of the dialog, so a double click or a retry after a dropped
 * connection records the payment once.
 */
export const COUNTER_METHODS = ['cash', 'cheque', 'bank_transfer'] as const;
type Method = (typeof COUNTER_METHODS)[number];

export interface CounterBill {
  id: string;
  number: string;
  owedPaise: number;
}

/** Today in India, 'YYYY-MM-DD'. */
export function indiaToday(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** '7,700.50' or '7700' to paise; null when it is not an amount. */
export function toPaise(text: string): number | null {
  const clean = text.replaceAll(',', '').replaceAll('₹', '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, frac = ''] = clean.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/** Paise as a rupee amount someone would type: 770050 → '7700.50', 770000 → '7700'. */
function typed(paise: number): string {
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

/** What is wrong with the form, in the school's words, before anything is sent. */
export function counterProblem(
  c: Strings['profile']['fees']['counter'],
  draft: { amount: string; method: Method; chequeNo: string; bank: string; utr: string },
  owedPaise: number,
): string | null {
  const paise = toPaise(draft.amount);
  if (paise === null || paise < 100) return c.badAmount;
  if (paise > owedPaise) return c.tooMuch(rupees(owedPaise));
  if (draft.method === 'cheque' && (!/^\d{6}$/.test(draft.chequeNo.trim()) || !draft.bank.trim())) return c.needCheque;
  if (draft.method === 'bank_transfer' && !/^[A-Za-z0-9]{6,30}$/.test(draft.utr.trim())) return c.needUtr;
  return null;
}

function said(c: Strings['profile']['fees']['counter'], error: unknown): string {
  if (error instanceof FeeWriteError) {
    if (error.status === 0) return c.offline;
    if (error.status === 403) return c.refused;
    return error.message ? `${c.failed} ${error.message}` : c.failed;
  }
  return c.failed;
}

export function RecordPaymentDialog({
  bill,
  source,
  onClose,
  onRecorded,
  onPrint,
}: {
  bill: CounterBill | null;
  source: ProfileSource;
  onClose: () => void;
  onRecorded: () => void;
  onPrint: (paymentId: string, receiptNo: string) => void;
}) {
  return bill ? (
    <RecordPanel key={bill.id} bill={bill} source={source} onClose={onClose} onRecorded={onRecorded} onPrint={onPrint} />
  ) : null;
}

function RecordPanel({
  bill,
  source,
  onClose,
  onRecorded,
  onPrint,
}: {
  bill: CounterBill;
  source: ProfileSource;
  onClose: () => void;
  onRecorded: () => void;
  onPrint: (paymentId: string, receiptNo: string) => void;
}) {
  const c = useStrings().profile.fees.counter;
  const today = indiaToday();
  const [key] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState({
    amount: typed(bill.owedPaise),
    method: 'cash' as Method,
    paidOn: today,
    chequeNo: '',
    bank: '',
    utr: '',
    note: '',
  });
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [done, setDone] = useState<CounterPayment | null>(null);
  const set = <K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const problem = counterProblem(c, draft, bill.owedPaise);

  async function save() {
    setTried(true);
    if (problem || sending) return;
    setSending(true);
    setRefusal(null);
    const body: RecordCounterPayment = {
      amountPaise: toPaise(draft.amount) ?? 0,
      method: draft.method,
      paidOn: draft.paidOn,
      idempotencyKey: key,
      ...(draft.method === 'cheque' ? { chequeNo: draft.chequeNo.trim(), bank: draft.bank.trim() } : {}),
      ...(draft.method === 'bank_transfer' ? { reference: draft.utr.trim() } : {}),
      ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
    };
    try {
      const recorded = await source.recordCounterPayment(bill.id, body);
      setDone(recorded);
      onRecorded();
    } catch (error) {
      setRefusal(said(c, error));
    } finally {
      setSending(false);
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      name="record-payment"
      title={c.recordFor(bill.number)}
      description={done ? undefined : c.lead}
      footer={
        done ? (
          <>
            <Button variant="outline" onClick={onClose} data-action="close">
              {c.close}
            </Button>
            <Button data-action="print-new-receipt" onClick={() => onPrint(done.paymentId, done.receiptNo)}>
              <Printer aria-hidden="true" />
              {c.printReceipt}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} data-action="cancel" disabled={sending}>
              {c.cancel}
            </Button>
            <Button onClick={() => void save()} data-action="save" disabled={sending || (tried && problem !== null)}>
              {sending ? c.saving : c.save}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <p className="m-0 text-body" role="status" data-state="recorded">
          {c.done(done.receiptNo, rupees(done.invoice.outstandingPaise))}
        </p>
      ) : (
        <>
          <p className="m-0 text-body font-semibold" data-part="owed-now">
            {c.owedNow(rupees(bill.owedPaise))}
          </p>
          <Field label={c.amount} hint={c.amountHint}>
            <Input
              inputMode="decimal"
              value={draft.amount}
              onChange={(e) => set('amount', e.target.value)}
              data-field="amount"
              autoFocus
            />
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{c.method}</span>
            <FilterPills
              value={draft.method}
              options={COUNTER_METHODS.map((k) => ({ key: k, label: c.methods[k] }))}
              onChange={(m) => set('method', m)}
              label={c.method}
              attr="data-method"
            />
          </div>
          <Field label={c.paidOn}>
            <Input type="date" max={today} value={draft.paidOn} onChange={(e) => set('paidOn', e.target.value)} data-field="paidOn" />
          </Field>
          {draft.method === 'cheque' ? (
            <>
              <Field label={c.chequeNo} hint={c.chequeNoHint}>
                <Input inputMode="numeric" maxLength={6} value={draft.chequeNo} onChange={(e) => set('chequeNo', e.target.value)} data-field="chequeNo" />
              </Field>
              <Field label={c.bank}>
                <Input maxLength={80} value={draft.bank} onChange={(e) => set('bank', e.target.value)} data-field="bank" />
              </Field>
            </>
          ) : null}
          {draft.method === 'bank_transfer' ? (
            <Field label={c.utr} hint={c.utrHint}>
              <Input maxLength={30} value={draft.utr} onChange={(e) => set('utr', e.target.value)} data-field="utr" />
            </Field>
          ) : null}
          <Field label={c.note}>
            <Textarea rows={2} maxLength={200} value={draft.note} onChange={(e) => set('note', e.target.value)} data-field="note" />
          </Field>
          {tried && problem ? (
            <p className="m-0 text-body text-destructive" role="alert" data-state="invalid">
              {problem}
            </p>
          ) : null}
          {refusal ? (
            <p className="m-0 text-body text-destructive" role="alert" data-state="refused">
              {refusal}
            </p>
          ) : null}
        </>
      )}
    </FormDialog>
  );
}

export interface BounceTarget {
  paymentId: string;
  receiptNo: string;
  paidOn: string;
}

export function BounceDialog({
  target,
  source,
  onClose,
  onBounced,
}: {
  target: BounceTarget | null;
  source: ProfileSource;
  onClose: () => void;
  onBounced: () => void;
}) {
  return target ? <BouncePanel key={target.paymentId} target={target} source={source} onClose={onClose} onBounced={onBounced} /> : null;
}

function BouncePanel({
  target,
  source,
  onClose,
  onBounced,
}: {
  target: BounceTarget;
  source: ProfileSource;
  onClose: () => void;
  onBounced: () => void;
}) {
  const c = useStrings().profile.fees.counter;
  const today = indiaToday();
  const [reason, setReason] = useState('');
  const [returnedOn, setReturnedOn] = useState(today);
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const problem = reason.trim() ? null : c.needReason;

  async function save() {
    setTried(true);
    if (problem || sending) return;
    setSending(true);
    setRefusal(null);
    try {
      const back = await source.bounceCheque(target.paymentId, { reason: reason.trim(), returnedOn });
      setDone(c.bounced(rupees(back.invoice.outstandingPaise)));
      onBounced();
    } catch (error) {
      setRefusal(said(c, error));
    } finally {
      setSending(false);
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      name="bounce-cheque"
      title={c.bounceFor(target.receiptNo)}
      description={done ? undefined : c.bounceLead}
      width={560}
      footer={
        done ? (
          <Button variant="outline" onClick={onClose} data-action="close">
            {c.close}
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} data-action="cancel" disabled={sending}>
              {c.cancel}
            </Button>
            <Button variant="destructive" onClick={() => void save()} data-action="save" disabled={sending}>
              {sending ? c.saving : c.bounceSave}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <p className="m-0 text-body" role="status" data-state="bounced">
          {done}
        </p>
      ) : (
        <>
          <Field label={c.reason}>
            <Input maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} data-field="reason" autoFocus />
          </Field>
          <Field label={c.returnedOn}>
            <Input
              type="date"
              min={target.paidOn}
              max={today}
              value={returnedOn}
              onChange={(e) => setReturnedOn(e.target.value)}
              data-field="returnedOn"
            />
          </Field>
          {tried && problem ? (
            <p className="m-0 text-body text-destructive" role="alert" data-state="invalid">
              {problem}
            </p>
          ) : null}
          {refusal ? (
            <p className="m-0 text-body text-destructive" role="alert" data-state="refused">
              {refusal}
            </p>
          ) : null}
        </>
      )}
    </FormDialog>
  );
}
