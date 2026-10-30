'use client';

/**
 * "Request a refund" in My learning (S4-PUB-25): a small menu on a paid
 * course's tile, and a dialog that says before anything is sent which way the
 * request will go - refunded at once inside the promise the course was sold
 * with, or to AI School to decide outside it - and asks why. The reason goes
 * to AI School only; the seller is never told who asked or why.
 *
 * The menu sits beside the tile's link, never inside it: a button inside a
 * link is invalid, and the browser splits the link in two.
 */
import { CircleDollarSign, MoreHorizontal, ReceiptText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { postJson } from '../auth/client.ts';
import { rupees } from '../market.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert } from '../ui/form.tsx';
import { Textarea } from '../ui/input.tsx';
import { Spinner } from '../ui/motion.tsx';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx';
import type { Purchase, RefundStatus } from './model.ts';
import { REFUND_REASON_MAX, REFUND_REASON_MIN, percent, refundOffer } from './model.ts';
import type { LearnStrings } from './strings.ts';

export interface RefundAnswer {
  status: RefundStatus;
  route: 'policy' | 'dispute';
}

/** The "⋯" on a paid course's tile, holding "Request a refund". Nothing for anything else. */
export function RefundMenu({ s, purchase, onAsked }: { s: LearnStrings; purchase: Purchase; onAsked: (a: RefundAnswer) => void }) {
  const offer = refundOffer(purchase);
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState(false);
  if (offer.kind !== 'ask') return null;
  return (
    <>
      <Popover open={menu} onOpenChange={setMenu}>
        <PopoverTrigger asChild>
          <Button
            variant="secondary"
            size="icon"
            className="size-9 rounded-full bg-white/90 shadow-soft backdrop-blur-sm hover:bg-white"
            aria-label={s.courseActions(purchase.courseTitle)}
            data-action="course-menu"
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-60 p-1.5">
          <button
            type="button"
            className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2.5 text-left text-sm font-semibold hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            onClick={() => {
              setMenu(false);
              setDialog(true);
            }}
            data-action="ask-refund"
          >
            <CircleDollarSign className="size-4 text-primary" aria-hidden="true" />
            {s.refundAsk}
          </button>
        </PopoverContent>
      </Popover>
      {dialog ? (
        <RefundDialog
          s={s}
          purchase={purchase}
          route={offer.route}
          onClose={() => setDialog(false)}
          onAsked={(a) => {
            onAsked(a);
          }}
        />
      ) : null}
    </>
  );
}

function RefundDialog({
  s,
  purchase: p,
  route,
  onClose,
  onAsked,
}: {
  s: LearnStrings;
  purchase: Purchase;
  route: 'policy' | 'dispute';
  onClose: () => void;
  onAsked: (a: RefundAnswer) => void;
}) {
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<RefundAnswer | null>(null);
  const short = reason.trim().length < REFUND_REASON_MIN;
  const until = p.refundableUntil ? new Date(p.refundableUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null;

  useEffect(() => {
    if (state !== 'sent') return;
    const t = setTimeout(onClose, 2600);
    return () => clearTimeout(t);
  }, [state, onClose]);

  const send = async () => {
    setTried(true);
    if (short) return;
    setState('sending');
    setError(null);
    const out = await postJson<{ request: RefundAnswer }>(`/api/learning/purchases/${p.id}/refund`, { reason: reason.trim() });
    if (!out.ok) {
      // This route's own refusals as well as the shared ones.
      const e: string = out.error;
      setState('idle');
      setError(
        e === 'offline'
          ? s.refundOffline
          : e === 'already'
            ? s.refundAlready
            : e === 'gateway'
              ? s.refundGateway
              : e === 'notPaid'
                ? s.refundNotPaid
                : s.refundFailed,
      );
      return;
    }
    setAnswer(out.data.request);
    setState('sent');
    onAsked(out.data.request);
  };

  const why =
    p.refundRefusal === 'window_closed'
      ? s.refundWhyWindow(until ?? '')
      : p.refundRefusal === 'watched_too_much'
        ? s.refundWhyWatched(percent(p.watchedBp))
        : s.refundWhyOther;

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={s.refundTitle}
      description={p.courseTitle}
      closeLabel={s.close}
      className="sm:max-w-lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={state === 'sending'}>
            {state === 'sent' ? s.close : s.cancel}
          </Button>
          {state === 'sent' ? null : (
            <Button variant="cta" onClick={() => void send()} disabled={state === 'sending'} data-action="send-refund">
              {state === 'sending' ? <Spinner className="[&_svg]:size-4" /> : null}
              {route === 'policy' ? s.refundSendPolicy : s.refundSendDispute}
            </Button>
          )}
        </div>
      }
    >
      <div className="grid gap-4" data-route={route}>
        <div className="flex items-center gap-3 rounded-[16px] border bg-muted/40 px-4 py-3">
          <ReceiptText className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">{s.by} {p.sellerName}</p>
            <p className="text-xs text-muted-foreground">{s.refundWatched(percent(p.watchedBp))}</p>
          </div>
          <p className="text-lg font-extrabold tabular-nums">{rupees(p.totalPaise)}</p>
        </div>

        {route === 'policy' ? (
          <Alert tone="success">{until ? s.refundPolicyBody(until) : s.refundPolicyBodyNoDate}</Alert>
        ) : (
          <Alert tone="info">
            <span className="font-bold">{why}</span> {s.refundDisputeBody}
          </Alert>
        )}

        {state === 'sent' && answer ? (
          <Alert tone="success" data-part="refund-sent">
            {answer.route === 'policy' ? s.refundSentPolicy : s.refundSentDispute}
          </Alert>
        ) : (
          <label className="grid gap-1.5">
            <span className="text-sm font-bold">{s.refundReasonLabel}</span>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={4}
              maxLength={REFUND_REASON_MAX}
              placeholder={s.refundReasonPlaceholder}
              disabled={state === 'sending'}
              aria-invalid={tried && short ? true : undefined}
              className="resize-y"
              data-field="refund-reason"
            />
            <span className="flex justify-between gap-2 text-xs text-muted-foreground">
              <span>{s.refundReasonPrivate}</span>
              <span className="tabular-nums">
                {reason.length}/{REFUND_REASON_MAX}
              </span>
            </span>
            {tried && short ? <span className="text-sm font-semibold text-destructive">{s.refundReasonShort}</span> : null}
          </label>
        )}
        {error ? <Alert tone="error">{error}</Alert> : null}
      </div>
    </Dialog>
  );
}

/** Where an asked refund stands, for the tile: one line and a tone. */
export function refundLine(s: LearnStrings, status: RefundStatus): { label: string; body: string; tone: 'highlight' | 'outline' } {
  switch (status) {
    case 'refunding':
      return { label: s.refundStatusRefunding, body: s.refundStatusRefundingBody, tone: 'highlight' };
    case 'open':
      return { label: s.refundStatusOpen, body: s.refundStatusOpenBody, tone: 'highlight' };
    case 'refunded':
      return { label: s.stageRefunded, body: s.stageRefundedBody, tone: 'outline' };
    case 'declined':
      return { label: s.refundStatusDeclined, body: s.refundStatusDeclinedBody, tone: 'outline' };
    default:
      return { label: s.refundStatusFailed, body: s.refundStatusFailedBody, tone: 'outline' };
  }
}
