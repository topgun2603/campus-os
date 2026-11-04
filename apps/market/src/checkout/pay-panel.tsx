'use client';

/**
 * Paying for, or cancelling, an order that stands unpaid (S4-MKT-06). The page
 * never says a payment went through: Razorpay's own window takes the money, and
 * the order turns paid only when the API has its signed word for it, so after
 * the window closes this asks again rather than assuming.
 */
import { motion } from 'framer-motion';
import { CreditCard, LoaderCircle, X } from 'lucide-react';
import { useState } from 'react';
import { formatINR } from '../cart.ts';

type Problem = 'not-set-up' | 'try-again' | 'offline' | 'changed' | 'forbidden' | null;

const WORDS: Record<Exclude<Problem, null>, string> = {
  'not-set-up': 'Online payment is not switched on yet. Your order is saved and its stock is held, and nothing has been charged.',
  'try-again': 'The payment could not be opened just now. Nothing was charged. Try again in a moment.',
  offline: 'You are offline. Nothing was charged. Connect and try again.',
  changed: 'This order has changed. Refresh the page to see where it stands.',
  forbidden: 'Your role can see this order but cannot pay for it or cancel it.',
};

interface Opened {
  orderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

const CHECKOUT_JS = 'https://checkout.razorpay.com/v1/checkout.js';

function loadCheckout(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = CHECKOUT_JS;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

async function post(path: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: response.status, data: (await response.json().catch(() => ({}))) as Record<string, unknown> };
}

function problemOf(status: number): Exclude<Problem, null> {
  if (status === 501) return 'not-set-up';
  if (status === 409) return 'changed';
  if (status === 403) return 'forbidden';
  return 'try-again';
}

export function PayPanel({ orderId, totalPaise, buyerName }: { orderId: string; totalPaise: number; buyerName: string }) {
  const [busy, setBusy] = useState<'pay' | 'cancel' | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [confirming, setConfirming] = useState(false);
  const [askCancel, setAskCancel] = useState(false);
  const path = `/api/orders/${encodeURIComponent(orderId)}`;

  /** The window has closed: the API decides, once Razorpay has told it. */
  const waitForWord = async () => {
    setConfirming(true);
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      window.location.reload();
    }
  };

  const pay = async () => {
    setProblem(null);
    if (!navigator.onLine) return setProblem('offline');
    setBusy('pay');
    try {
      const { status, data } = await post(`${path}/pay`, {});
      if (status !== 200) return setProblem(problemOf(status));
      const opened = data as unknown as Opened;
      if (!(await loadCheckout()) || !window.Razorpay) return setProblem('try-again');
      new window.Razorpay({
        key: opened.keyId,
        order_id: opened.orderId,
        amount: opened.amountPaise,
        currency: opened.currency,
        name: buyerName,
        handler: () => void waitForWord(),
      }).open();
    } catch {
      setProblem(navigator.onLine ? 'try-again' : 'offline');
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    setProblem(null);
    if (!navigator.onLine) return setProblem('offline');
    setBusy('cancel');
    try {
      const { status } = await post(`${path}/cancel`, {});
      if (status === 200) return window.location.reload();
      setProblem(problemOf(status));
    } catch {
      setProblem(navigator.onLine ? 'try-again' : 'offline');
    } finally {
      setBusy(null);
    }
  };

  if (confirming) {
    return (
      <div className="rounded-card border bg-card p-5 shadow-soft" role="status" data-view="confirming">
        <p className="flex items-center gap-2 text-[15px] font-semibold">
          <motion.span animate={{ rotate: 360 }} transition={{ duration: 0.9, ease: 'linear', repeat: Infinity }} className="inline-flex">
            <LoaderCircle className="size-4" aria-hidden="true" />
          </motion.span>
          Confirming your payment with the bank
        </p>
        <p className="mt-1 text-[13.5px] text-muted-foreground">This page updates itself. You will not be charged twice if you leave it.</p>
      </div>
    );
  }

  return (
    <div className="rounded-card border bg-card p-5 shadow-soft" data-view="pay-panel">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[13px] text-muted-foreground">To pay</p>
          <p className="text-[24px] font-extrabold tracking-[-0.02em] tabular-nums">{formatINR(totalPaise)}</p>
          <p className="text-[13px] text-muted-foreground">Held in escrow until each seller ships or you collect.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void pay()}
            disabled={busy !== null}
            data-action="pay"
            className="inline-flex h-12 items-center gap-2 rounded-xl bg-cta px-6 text-[15px] font-bold text-cta-foreground disabled:opacity-60"
          >
            {busy === 'pay' ? <LoaderCircle className="size-4" aria-hidden="true" /> : <CreditCard className="size-4" aria-hidden="true" />}
            Pay now
          </button>
          {askCancel ? (
            <button type="button" onClick={() => void cancel()} disabled={busy !== null} data-action="cancel-confirm" className="inline-flex h-12 items-center gap-2 rounded-xl border border-destructive/40 px-5 text-[14px] font-semibold text-destructive disabled:opacity-60">
              Yes, cancel this order
            </button>
          ) : (
            <button type="button" onClick={() => setAskCancel(true)} data-action="cancel" className="inline-flex h-12 items-center gap-2 rounded-xl border px-5 text-[14px] font-semibold">
              <X className="size-4" aria-hidden="true" /> Cancel
            </button>
          )}
        </div>
      </div>
      {problem ? (
        <p role="alert" className="mt-4 rounded-xl bg-muted p-3 text-[14px]" data-problem={problem}>
          {WORDS[problem]}
        </p>
      ) : null}
    </div>
  );
}
