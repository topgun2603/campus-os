import type { PoolClient } from 'pg';

/**
 * How long an open order counts against what a bill still owes (S2-PAY-11).
 *
 * A pending payment is not money - the invoice's totals count only what
 * arrived - but it is a checkout somebody may be about to complete. Two of
 * them opened on the same bill in different minutes could each be paid, so
 * an order still open counts as spoken for. Not for ever: a family who
 * closes the checkout and walks away must be able to pay the bill later,
 * and the reconcile pass asks the aggregator about anything older than this
 * (PaymentsService.reconcile's default). An order older than this that is
 * paid after all is caught at the capture instead, where a payment beyond
 * what is owed is refunded rather than credited.
 */
export const LIVE_ORDER_MINUTES = 30;

/**
 * How long a pending row still waiting for its order counts against the bill
 * (S2-PAY-06).
 *
 * The order is asked for after the row commits, so for the length of one
 * aggregator call a row has no order yet - and it must count, or a second
 * checkout opened in that moment would read the whole balance as free. But a
 * row whose order never came - the process died mid-call - is not a checkout
 * anybody holds, and must not block the bill for half an hour. Every call is
 * bounded well inside this (razorpay.ts), so a row older than this with no
 * order is one nobody is still asking about.
 */
export const ORDERLESS_LIVE_SECONDS = 120;

export interface Owed {
  readonly id: string;
  readonly branchId: string;
  readonly studentId: string;
  readonly number: string;
  readonly status: string;
  readonly netPaise: number;
  readonly paidPaise: number;
  /** Open orders against the bill, younger than LIVE_ORDER_MINUTES. */
  readonly livePaise: number;
  /** What the bill still owes: net less what arrived. */
  readonly outstandingPaise: number;
  /** What may still be asked for: outstanding less the live orders. */
  readonly availablePaise: number;
}

/**
 * What one bill owes, inside the caller's transaction, with the bill locked.
 *
 * The lock is the point. Every path that opens a payment against a bill or
 * credits one asks this first, so two of them at once take turns: the second
 * sees the first's pending row, or its capture, and not the bill as it was
 * before either. Without it, two checkouts opened in the same instant each
 * read the whole balance as available.
 *
 * `excluding` leaves one payment out of the live orders - the one being
 * captured, which is not a rival to itself.
 */
export async function owedOn(
  client: PoolClient,
  invoiceId: string,
  options: { excluding?: string } = {},
): Promise<Owed | undefined> {
  const { rows } = await client.query<{
    id: string;
    branch_id: string;
    student_id: string;
    number: string;
    status: string;
    net_paise: string;
    paid_paise: string;
  }>(
    `SELECT id, branch_id, student_id, number, status, net_paise, paid_paise
       FROM invoice WHERE id = $1 FOR UPDATE`,
    [invoiceId],
  );
  const invoice = rows[0];
  if (!invoice) return undefined;

  const { rows: live } = await client.query<{ paise: string }>(
    `SELECT coalesce(sum(amount_paise), 0) AS paise
       FROM payment
      WHERE invoice_id = $1
        AND status = 'pending'
        AND created_at > now() - make_interval(mins => $2)
        AND (provider_ref IS NOT NULL OR created_at > now() - make_interval(secs => $4))
        AND ($3::uuid IS NULL OR id <> $3)`,
    [invoiceId, LIVE_ORDER_MINUTES, options.excluding ?? null, ORDERLESS_LIVE_SECONDS],
  );

  const netPaise = Number(invoice.net_paise);
  const paidPaise = Number(invoice.paid_paise);
  const livePaise = Number(live[0]?.paise ?? 0);
  const outstandingPaise = Math.max(netPaise - paidPaise, 0);
  return {
    id: invoice.id,
    branchId: invoice.branch_id,
    studentId: invoice.student_id,
    number: invoice.number,
    status: invoice.status,
    netPaise,
    paidPaise,
    livePaise,
    outstandingPaise,
    availablePaise: Math.max(outstandingPaise - livePaise, 0),
  };
}
