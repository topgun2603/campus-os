import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { rupees } from '../finance/finance.service';
import { CommissionInvoicesService } from './commission-invoices.service';
import { CourseSalesService } from './course-sales.service';
import { MandatesService } from './mandates.service';
import { creatorKycBlock, creatorKycWords } from './creator-kyc-gate';
import { collectingDestination } from './linked-account';
import { ORDERLESS_LIVE_SECONDS, owedOn } from './owed';
import type { Owed } from './owed';
import { NotificationsService } from '../notifications/notifications.service';
import { failDonationWithin, receiptDonationWithin, refundDonationWithin } from '../alumni/donation-receipts';
import { Razorpay, RazorpayError, RazorpayUnavailableError, aggregatorError } from './razorpay';
import { applyChargeCapture } from '../marketplace/seller-charges.service';
import { applyStoreCapture } from '../marketplace/store-capture';
import type {
  PlatformLeg,
  RazorpayOrder,
  RazorpayPayment,
  RazorpayRefund,
  RazorpayTransfer,
  SchoolDestination,
} from './razorpay';
import type {
  PaymentOrder,
  PaymentRecord,
  ReconcileResult,
  StartPayment,
} from './payments.dto';

/** The one provider this module speaks to. ADR-0007. */
const PROVIDER = 'razorpay';

/**
 * Taking a fee through the aggregator.
 *
 * Three jobs, and the middle one is the one that has to be right.
 *
 * **The order.** A pending payment row is written first and the order is
 * created against it, so a row exists before any money can move. The
 * reverse - create at the aggregator, then record - loses the payment
 * entirely if this process dies in between, and the family has been
 * charged.
 *
 * **The webhook.** Razorpay is the authority on whether money arrived,
 * not the browser: a parent's phone dying on the confirmation screen
 * must not lose a payment, and a browser that says "paid" must not be
 * believed. Everything here is therefore driven by a signed webhook.
 *
 * **Reconciliation.** Webhooks are dropped, mis-delivered, or arrive
 * while this service is restarting. A payment pending here and captured
 * there is money a school has and does not know about, and asking is
 * the only way to find it.
 *
 * What this deliberately does not do is touch the invoice's totals. A
 * trigger recomputes them from payments whose status is 'succeeded', so
 * marking a payment succeeded *is* crediting the invoice. A service that
 * also added to `paid_paise` would double-count, which is the bug that
 * reaches a parent as a receipt for money they did not pay.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly razorpay: Razorpay,
    private readonly mandates: MandatesService,
    private readonly courseSales: CourseSalesService,
    private readonly notifications: NotificationsService,
    private readonly commissionInvoices: CommissionInvoicesService,
  ) {}

  /**
   * Opens a payment: a pending row here, an order there.
   *
   * The amount defaults to what is outstanding, computed from the
   * invoice's own derived columns rather than from anything a client
   * sends. A browser that could name the amount could name a rupee.
   */
  /*
   * No actor argument: `mutate` takes the label from the request context
   * and writes it onto every audit event itself, so passing one here
   * would be a second source for the same fact.
   */
  async start(body: StartPayment): Promise<PaymentOrder> {
    /*
     * Three steps, and only the first and last hold a connection (S2-PAY-06).
     *
     * The row first, in its own short transaction, with the bill read locked
     * (S2-PAY-11): two checkouts opened on one bill at once - the office's
     * and a parent's, or a parent's on two phones - take turns, and the
     * second sees the first's pending row rather than the whole balance.
     *
     * Then the order, with no transaction open. An aggregator call made
     * inside one holds a pooled connection, and the bill's lock, for as long
     * as the aggregator takes; on fee-deadline evening that was every
     * request queued behind one slow vendor.
     *
     * Then the order is written onto the row. A row with no order is not a
     * checkout anybody can pay: if the call fails or times out the row is
     * marked failed, and if this process dies first the row stops counting
     * against the bill within minutes (owed.ts) and the reconcile pass
     * closes it. An order created at the aggregator whose id never reached
     * us is an order nobody holds, so nobody can pay it - which is why
     * asking again is safe.
     */
    const opened = await this.db.mutate(async (client, audit) => {
      const invoice = await owedOn(client, body.invoiceId);
      if (!invoice) throw new NotFoundException('No such invoice.');
      if (invoice.status === 'void') {
        throw new UnprocessableEntityException('That invoice was voided and cannot be paid.');
      }
      if (invoice.status === 'draft') {
        throw new UnprocessableEntityException(
          'That invoice has not been issued yet, so there is nothing to pay.',
        );
      }

      const outstanding = invoice.outstandingPaise;
      if (outstanding <= 0) {
        throw new ConflictException('That invoice is already paid in full.');
      }
      const asked = body.amountPaise ?? outstanding;
      if (asked > outstanding) {
        // Refusing rather than clamping: a family that meant to pay the
        // whole bill and typed a digit too many should be told, not
        // quietly charged a different amount.
        throw new UnprocessableEntityException(
          `That is more than the ${rupees(outstanding)} outstanding on this invoice.`,
        );
      }

      // Before anything is written: a school that cannot be paid does not
      // get a pending row, let alone an order (ADR-0007).
      const destination = await collectingDestination(client);

      const row = await this.insertPending(client, {
        invoice,
        askedPaise: asked,
        namedAmount: body.amountPaise !== undefined,
        destination,
      });

      if (row.existing) {
        /*
         * The same payment, opened moments ago - a parent's second tap.
         *
         * The order they already have is the answer, not a second one. A
         * second order would be written over the first on this row, and a
         * family that then paid the first - the checkout their phone was
         * already showing - would be charged against an order nobody here
         * can find: the webhook would be "unknown", reconciliation asks
         * about the second order, and the money would reach the school
         * with no invoice credited.
         */
        audit({
          action: 'payment.start_replayed',
          entityType: 'payment',
          entityId: row.id,
          branchId: invoice.branchId,
          summary: `${rupees(row.amountPaise)} against ${invoice.number}, already open`,
          after: { orderId: row.existing.orderId, amountPaise: row.amountPaise },
        });
        return { ...row, invoice, destination };
      }

      audit({
        action: row.inFlight ? 'payment.open_rejoined' : 'payment.opened',
        entityType: 'payment',
        entityId: row.id,
        branchId: invoice.branchId,
        summary: row.inFlight
          ? `${rupees(row.amountPaise)} against ${invoice.number}, its order still being asked for`
          : `${rupees(row.amountPaise)} against ${invoice.number}, asking the aggregator`,
        after: {
          amountPaise: row.amountPaise,
          invoiceId: invoice.id,
          transferTo: destination.linkedAccount,
        },
      });
      return { ...row, invoice, destination };
    });

    if (opened.existing) {
      return {
        paymentId: opened.id,
        orderId: opened.existing.orderId,
        amountPaise: opened.amountPaise,
        currency: opened.existing.currency,
        keyId: this.publishableKey(),
      };
    }

    const { invoice, destination } = opened;
    return this.placeOrder({
      paymentId: opened.id,
      branchId: invoice.branchId,
      amountPaise: opened.amountPaise,
      // The same receipt for every attempt on this row, so the aggregator's
      // dashboard ties any order an unanswered call did create back to it.
      receipt: `${invoice.number}/${opened.id.slice(0, 8)}`,
      destination,
      notes: { invoice: invoice.number, invoiceId: invoice.id },
      summary: `${rupees(opened.amountPaise)} against ${invoice.number}`,
      after: { invoiceId: invoice.id },
    });
  }

  /**
   * Writes the pending row for a course order, inside the caller's
   * transaction - the one that wrote the course order.
   *
   * No order is asked for here (S2-PAY-06): the caller commits, then calls
   * placeOrder with what this returns, so no transaction is open while the
   * aggregator is asked. The amount is the order's, which the caller
   * computed from the listing; nothing a client sent reaches it.
   *
   * One payment per course order, by index (0043), and the idempotency key
   * is the order's own id.
   */
  async openForCourseOrder(
    client: PoolClient,
    input: {
      courseOrderId: string;
      branchId: string;
      amountPaise: number;
      /** A network sale's commission leg, as the order recorded it (ADR-0015). */
      platformLeg?: PlatformLeg | null;
    },
  ): Promise<{ paymentId: string; destination: SchoolDestination }> {
    const destination = await collectingDestination(client);
    const leg = input.platformLeg && input.platformLeg.amountPaise > 0 ? input.platformLeg : null;

    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO payment
         (tenant_id, branch_id, course_order_id, amount_paise, method, status, escrow_state,
          provider, idempotency_key, transfer_account_ref, platform_leg_account_ref,
          platform_leg_paise)
       VALUES (app_current_tenant_id(), $1, $2, $3, 'upi', 'pending', 'held', $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        input.branchId,
        input.courseOrderId,
        input.amountPaise,
        PROVIDER,
        `course:${input.courseOrderId}`,
        destination.linkedAccount,
        leg?.linkedAccount ?? null,
        leg?.amountPaise ?? 0,
      ],
    );
    const paymentId = rows[0]?.id;
    if (!paymentId) throw new ConflictException('That payment could not be opened.');
    return { paymentId, destination };
  }

  /**
   * Writes the pending row for an online donation, inside the caller's
   * transaction - the one that wrote the donation (S4-API-10).
   *
   * The same path a course order takes: no order is asked for here, the
   * caller commits and then calls placeOrder. The money goes to the school's
   * own linked account and nowhere else: a donation carries no platform leg,
   * and the table refuses one (0141). One payment per donation, by index.
   */
  async openForDonation(
    client: PoolClient,
    input: { donationId: string; branchId: string; amountPaise: number },
  ): Promise<{ paymentId: string; destination: SchoolDestination }> {
    const destination = await collectingDestination(client);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO payment
         (tenant_id, branch_id, donation_id, amount_paise, method, status, escrow_state,
          provider, idempotency_key, transfer_account_ref)
       VALUES (app_current_tenant_id(), $1, $2, $3, 'upi', 'pending', 'held', $4, $5, $6)
       RETURNING id`,
      [input.branchId, input.donationId, input.amountPaise, PROVIDER, `donation:${input.donationId}`, destination.linkedAccount],
    );
    const paymentId = rows[0]?.id;
    if (!paymentId) throw new ConflictException('That payment could not be opened.');
    return { paymentId, destination };
  }

  /**
   * Asks the aggregator for the order a pending row is waiting for, with no
   * transaction open, and writes it onto the row (S2-PAY-06).
   *
   * Every call to the aggregator is bounded (razorpay.ts), so this returns
   * within the deadline whatever the aggregator does. When there is no
   * order - refused, timed out, unreachable - the row is marked failed in a
   * short transaction of its own, and the caller is told plainly whether
   * trying again is worth it. Nothing was charged: a family pays an order,
   * and no order reached anybody.
   *
   * Two attempts on one row - a double tap while the first was still
   * waiting - may each create an order there. Only the first written here
   * counts; the other is answered with it, and the spare order is never
   * shown to anybody, so it is never paid.
   */
  async placeOrder(input: {
    paymentId: string;
    branchId: string;
    amountPaise: number;
    receipt: string;
    destination: SchoolDestination;
    /** A network sale's commission leg, read back from its payment row (ADR-0015). */
    platformLeg?: PlatformLeg | null;
    notes: Record<string, string>;
    summary: string;
    after: Record<string, unknown>;
  }): Promise<PaymentOrder> {
    let order: RazorpayOrder;
    try {
      order = await this.razorpay.createOrder({
        amountPaise: input.amountPaise,
        receipt: input.receipt,
        destination: input.destination,
        platformLeg: input.platformLeg ?? null,
        notes: input.notes,
      });
    } catch (error) {
      await this.orderFailed(input.paymentId, input.branchId, error);
      throw aggregatorError(error, 'order');
    }

    const placed = await this.db.mutate<PaymentOrder | { kycLapsed: string }>(async (client, audit) => {
      /*
       * A creator whose KYC lapsed while this order was being asked for
       * (S4-PAY-04). The checkout read it active a moment ago; if it is not
       * now, the order the aggregator just made is never handed out, so it is
       * never paid, and the row closes as failed. Locked FOR SHARE: once this
       * commits with the order written, a suspension is after it, not between.
       */
      const lapsed = await creatorKycBlock(client, true);
      if (lapsed) {
        const closed = await client.query<{ course_order_id: string | null }>(
          `UPDATE payment
              SET status = 'failed',
                  provider_payload = coalesce(provider_payload, '{}'::jsonb) || $2::jsonb
            WHERE id = $1 AND status = 'pending' AND provider_ref IS NULL
            RETURNING course_order_id`,
          [input.paymentId, JSON.stringify({ orderRefused: { creatorKyc: lapsed, unusedOrderId: order.id } })],
        );
        audit({
          action: 'payment.order_refused_creator_kyc',
          entityType: 'payment',
          entityId: input.paymentId,
          branchId: input.branchId,
          summary: `The creator’s KYC is ${lapsed}, so the order was not handed out and nothing can be paid`,
          after: { kycState: lapsed, unusedOrderId: order.id, closed: closed.rows.length > 0 },
        });
        const courseOrderId = closed.rows[0]?.course_order_id;
        if (courseOrderId) await this.courseSales.failWithin(client, audit, courseOrderId);
        return { kycLapsed: lapsed };
      }

      const { rows } = await client.query<{ id: string }>(
        `UPDATE payment
            SET provider = $2, provider_ref = $3, provider_payload = $4, transfer_account_ref = $5
          WHERE id = $1 AND status = 'pending' AND provider_ref IS NULL
          RETURNING id`,
        [
          input.paymentId,
          PROVIDER,
          order.id,
          JSON.stringify({ order }),
          input.destination.linkedAccount,
        ],
      );

      if (!rows[0]) {
        const { rows: now } = await client.query<{
          status: string;
          provider_ref: string | null;
          currency: string | null;
        }>(
          `SELECT status, provider_ref, provider_payload -> 'order' ->> 'currency' AS currency
             FROM payment WHERE id = $1`,
          [input.paymentId],
        );
        const current = now[0];
        if (current?.status === 'pending' && current.provider_ref) {
          // The other attempt's order was written first, and is the answer.
          audit({
            action: 'payment.start_replayed',
            entityType: 'payment',
            entityId: input.paymentId,
            branchId: input.branchId,
            summary: `${input.summary}, already open`,
            after: { orderId: current.provider_ref, unusedOrderId: order.id },
          });
          return {
            paymentId: input.paymentId,
            orderId: current.provider_ref,
            amountPaise: input.amountPaise,
            currency: current.currency ?? 'INR',
            keyId: this.publishableKey(),
          };
        }
        // Given up on meanwhile - another attempt's call failed. Not a
        // checkout to hand out; the order this call made is never shown.
        throw new ServiceUnavailableException(
          'The payment could not be opened just now. Nothing was charged; try again.',
        );
      }

      audit({
        action: 'payment.started',
        entityType: 'payment',
        entityId: input.paymentId,
        branchId: input.branchId,
        summary: input.summary,
        after: {
          orderId: order.id,
          amountPaise: input.amountPaise,
          transferTo: input.destination.linkedAccount,
          ...(input.platformLeg?.amountPaise
            ? {
                sellerLegPaise: input.amountPaise - input.platformLeg.amountPaise,
                platformLegPaise: input.platformLeg.amountPaise,
                platformLegTo: input.platformLeg.linkedAccount,
              }
            : {}),
          ...input.after,
        },
      });

      return {
        paymentId: input.paymentId,
        orderId: order.id,
        amountPaise: input.amountPaise,
        currency: order.currency,
        // Publishable, and the only half of the pair that may leave this
        // process. The secret signs; the key id identifies.
        keyId: this.publishableKey(),
      };
    });
    if ('kycLapsed' in placed) {
      throw new UnprocessableEntityException({
        message:
          `This creator’s KYC ${creatorKycWords(placed.kycLapsed)}, so nothing of theirs can be sold until it ` +
          'is active again. Nothing was charged.',
        code: 'creator_kyc_not_active',
        kycState: placed.kycLapsed,
      });
    }
    return placed;
  }

  /**
   * The aggregator gave no order: the row is closed as failed, and a course
   * order waiting on it with it, so nothing is left counting against a bill
   * or holding a purchase open.
   *
   * Guarded on the row still having no order, so a slow attempt that fails
   * after a quicker one succeeded leaves the quicker one's checkout alone.
   * Best effort: if even this cannot be written, the row is an orderless
   * pending one, which stops counting against its bill on its own (owed.ts)
   * and is closed by the reconcile pass.
   */
  private async orderFailed(paymentId: string, branchId: string, error: unknown): Promise<void> {
    const timedOut = error instanceof RazorpayUnavailableError && error.timedOut;
    const reason =
      error instanceof RazorpayUnavailableError || error instanceof RazorpayError
        ? error.detail
        : (error as Error).message;
    try {
      await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ course_order_id: string | null; donation_id: string | null }>(
          `UPDATE payment
              SET status = 'failed',
                  provider_payload = coalesce(provider_payload, '{}'::jsonb) || $2::jsonb
            WHERE id = $1 AND status = 'pending' AND provider_ref IS NULL
            RETURNING course_order_id, donation_id`,
          [paymentId, JSON.stringify({ orderFailed: { reason, timedOut } })],
        );
        audit({
          action: 'payment.order_failed',
          entityType: 'payment',
          entityId: paymentId,
          branchId,
          summary: timedOut
            ? 'The aggregator did not answer in time, so no order was opened.'
            : `The aggregator gave no order: ${reason}`,
          after: { reason, timedOut, closed: rows.length > 0 },
        });
        const courseOrderId = rows[0]?.course_order_id;
        if (courseOrderId) await this.courseSales.failWithin(client, audit, courseOrderId);
        const donationId = rows[0]?.donation_id;
        if (donationId) await failDonationWithin(client, audit, donationId);
      });
    } catch (recordError) {
      this.logger.error(
        `Payment ${paymentId}: no order (${reason}), and that could not be recorded: ` +
          (recordError as Error).message,
      );
    }
  }

  /** The publishable half of the key pair, for a checkout. Never the secret. */
  publishableKey(): string {
    return this.razorpay.config()?.keyId ?? '';
  }

  /**
   * Returns a captured payment in full, inside the caller's transaction.
   *
   * The aggregator is asked first and the row is changed only once it has
   * agreed: if the refund call fails, the caller's transaction rolls back and
   * nothing here claims money went back that did not. The refund is against
   * the captured attempt's own id, which only the capture webhook told us.
   */
  async refundWithin(
    client: PoolClient,
    audit: AuditRecorder,
    paymentId: string,
    notes: Record<string, string>,
  ): Promise<{ refundId: string }> {
    const { rows } = await client.query<{
      status: string;
      amount_paise: string;
      branch_id: string;
      captured_id: string | null;
      transfer_account_ref: string | null;
      platform_leg_account_ref: string | null;
      platform_leg_paise: string;
    }>(
      `SELECT status, amount_paise, branch_id, transfer_account_ref, platform_leg_account_ref,
              platform_leg_paise, provider_payload -> 'capture' ->> 'id' AS captured_id
         FROM payment WHERE id = $1 FOR UPDATE`,
      [paymentId],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException('No such payment.');
    if (row.status !== 'succeeded') {
      throw new ConflictException(`That payment is ${row.status}, so there is nothing to refund.`);
    }
    if (!row.captured_id) {
      throw new UnprocessableEntityException(
        'That payment has no captured attempt on record, so the aggregator has nothing to ' +
          'refund it against. Reconcile it first.',
      );
    }
    if (!row.transfer_account_ref) {
      /*
       * Taken before orders named the school (S2-PAY-05), so its money went
       * to the platform and there is no transfer to reverse. Reversing
       * "all" of nothing is behaviour nobody has checked; a person decides.
       * No such payment exists anywhere - nothing was ever collected - and
       * this keeps it that way rather than guessing.
       */
      throw new UnprocessableEntityException(
        'That payment was taken without a transfer to the school’s linked account, so it ' +
          'cannot be refunded from the school. It needs to be resolved by hand.',
      );
    }

    // The refund comes back out of every account the money went to
    // (`reverse_all`): the school's, and on a network sale with a commission
    // the platform's too (ADR-0015), each returning what it received.
    const platformLegPaise = Number(row.platform_leg_paise);
    const refund = await this.razorpay.refundPayment({
      paymentId: row.captured_id,
      amountPaise: Number(row.amount_paise),
      notes,
    });

    await client.query(
      `UPDATE payment
          SET status = 'refunded',
              escrow_state = 'refunded',
              provider_payload = coalesce(provider_payload, '{}'::jsonb) || $2::jsonb
        WHERE id = $1`,
      [paymentId, JSON.stringify({ refund })],
    );

    audit({
      action: 'payment.refunded',
      entityType: 'payment',
      entityId: paymentId,
      branchId: row.branch_id,
      summary: `${rupees(Number(row.amount_paise))} returned`,
      after: {
        refundId: refund.id,
        razorpayId: row.captured_id,
        status: refund.status,
        transferReversedFrom: row.transfer_account_ref,
        ...(platformLegPaise > 0
          ? {
              sellerLegReversedPaise: Number(row.amount_paise) - platformLegPaise,
              platformLegReversedPaise: platformLegPaise,
              platformLegReversedFrom: row.platform_leg_account_ref,
            }
          : {}),
      },
    });

    return { refundId: refund.id };
  }

  /**
   * A pending payment, before anybody has paid anything.
   *
   * `idempotency_key` is the order's own natural key: one open payment
   * per invoice per minute for each amount named, and one for "the rest of
   * the bill" - which is what a caller naming no amount asks for, whatever
   * it comes to. A parent double-tapping "pay" gets one row rather than two
   * orders.
   *
   * The bill is locked by the caller (owedOn), so the questions below are
   * asked of a bill nobody else is opening a payment on at the same moment.
   */
  private async insertPending(
    client: PoolClient,
    input: {
      invoice: Owed;
      /** What the caller asked for: their amount, or the whole outstanding balance. */
      askedPaise: number;
      /** Whether the caller named an amount, rather than leaving it to the bill. */
      namedAmount: boolean;
      destination: SchoolDestination;
    },
  ): Promise<{
    id: string;
    amountPaise: number;
    existing: { orderId: string; currency: string } | null;
    /** The row exists and another request is still asking for its order. */
    inFlight: boolean;
  }> {
    const { invoice } = input;
    const minute = new Date().toISOString().slice(0, 16);
    let key = input.namedAmount
      ? `pay:${invoice.id}:${input.askedPaise}:${minute}`
      : `pay:${invoice.id}:rest:${minute}`;

    /*
     * This exact payment, opened moments ago: a parent who pressed the
     * button twice. The honest answer is the order they already have - the
     * order, not only the row (S2-PAY-08) - rather than a second one. Asked
     * before the live orders are counted, because that order is one of them.
     *
     * A pending row with no order yet is the first press still waiting for
     * the aggregator (S2-PAY-06). The second press asks for the same row's
     * order too; whichever answer is written first is both presses' checkout.
     *
     * A row closed because the aggregator gave it no order was never a
     * checkout, so trying again is a fresh attempt under a key of its own.
     * One that failed after it had an order - within the same minute - is not
     * an open checkout to hand back, and is refused rather than given a
     * second order over the first.
     */
    const { rows: existing } = await client.query<{
      id: string;
      status: string;
      provider_ref: string | null;
      amount_paise: string;
      currency: string | null;
    }>(
      `SELECT id, status, provider_ref, amount_paise,
              provider_payload -> 'order' ->> 'currency' AS currency
         FROM payment WHERE idempotency_key = $1 FOR UPDATE`,
      [key],
    );
    const found = existing[0];
    if (found?.status === 'pending' && found.provider_ref) {
      return {
        id: found.id,
        amountPaise: Number(found.amount_paise),
        existing: { orderId: found.provider_ref, currency: found.currency ?? 'INR' },
        inFlight: false,
      };
    }
    if (found?.status === 'pending') {
      return { id: found.id, amountPaise: Number(found.amount_paise), existing: null, inFlight: true };
    }
    if (found?.status === 'failed' && !found.provider_ref) {
      key = `${key}:${randomUUID()}`;
    } else if (found) {
      throw new ConflictException(
        'A payment for this amount was opened against this invoice a moment ago. Check ' +
          'whether it went through before paying again.',
      );
    }

    /*
     * A bill is paid once (S2-PAY-11). An order still open on it is money
     * somebody may be about to send, so it is spoken for: a second checkout
     * may ask for what is left and no more. Without this, orders opened in
     * different minutes - the office's and a parent's, or a parent's on two
     * phones - could each be paid in full.
     */
    const available = invoice.availablePaise;
    if (available <= 0) {
      throw new ConflictException(
        'A payment for the rest of this invoice is already open and has not finished. ' +
          'Check whether it went through before paying again.',
      );
    }
    const amountPaise = input.namedAmount ? input.askedPaise : available;
    if (amountPaise > available) {
      throw new UnprocessableEntityException(
        `That is more than the ${rupees(available)} left to pay on this invoice: ` +
          `${rupees(invoice.livePaise)} is in a payment that has not finished yet.`,
      );
    }

    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO payment
         (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
          provider, idempotency_key, transfer_account_ref)
       VALUES (app_current_tenant_id(), $1, $2, $3, 'upi', 'pending', 'held', $4, $5, $6)
       ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
       RETURNING id`,
      [
        invoice.branchId,
        invoice.id,
        amountPaise,
        PROVIDER,
        key,
        input.destination.linkedAccount,
      ],
    );
    const created = rows[0]?.id;
    if (!created) {
      // The same key, written since the lookup above - which the bill's lock
      // rules out, and which is refused rather than guessed at if it happens.
      throw new ConflictException(
        'A payment for this amount was opened against this invoice a moment ago. Check ' +
          'whether it went through before paying again.',
      );
    }
    return { id: created, amountPaise, existing: null, inFlight: false };
  }

  /**
   * What Razorpay says happened, applied once.
   *
   * The signature is checked by the controller before this is called, so
   * by here the event is known to be theirs. What is left is deciding
   * whether it changes anything, and refusing to act on the two shapes
   * that must never be believed: a payment we have no record of, and an
   * amount that is not the amount we asked for.
   */
  async applyWebhook(event: WebhookEvent): Promise<'applied' | 'ignored' | 'unknown'> {
    if (event.event === 'transfer.processed' || event.event === 'transfer.failed') {
      return this.transferEvent(event);
    }

    const entity = event.payload?.payment?.entity;
    if (!entity) return 'ignored';

    const orderId = entity.order_id;
    if (!orderId) {
      // A payment with no order is not one of ours: every payment this
      // service opens is created against an order it made.
      this.logger.warn(`Razorpay ${event.event} for payment ${entity.id} with no order`);
      return 'unknown';
    }

    const found = await this.findByOrder(orderId);
    if (!found) {
      // A marketplace checkout is not a school's payment, so it is not on that table (0244).
      const checkout = await this.db.resolveStoreCheckoutByRef(PROVIDER, orderId);
      if (checkout) {
        return event.event === 'payment.captured' ? applyStoreCapture(this.db, checkout.tenantId, checkout.id, entity) : 'ignored';
      }
      // What a seller owes the platform is on neither table (S4-MKT-09).
      if (event.event === 'payment.captured') {
        const charge = await applyChargeCapture(this.db, orderId, entity);
        if (charge) return charge;
      }
      /*
       * Not an error, and deliberately not a 4xx to Razorpay.
       *
       * An unknown order is a webhook for a different environment
       * pointed at this one, or a payment created outside this service.
       * Answering with a failure makes Razorpay retry it for days.
       */
      this.logger.warn(`Razorpay ${event.event} for unknown order ${orderId}`);
      return 'unknown';
    }

    if (event.event === 'payment.captured') {
      // A capture returned, or held for the office, is still an event dealt
      // with: answered 2xx, so the aggregator stops retrying it. A held one
      // stays pending, and the reconcile pass meets it again.
      const outcome = await this.capture(found.tenantId, found.id, entity);
      if (outcome === 'applied') {
        void this.notifications.paymentCaptured(found.tenantId, found.id);
        // The platform's commission invoice to the seller, in the platform's
        // own tenant once the seller's transaction has committed (S2-PAY-15).
        await this.commissionInvoices.afterPayment(found.tenantId, found.id);
      }
      return outcome === 'refunded' ? 'applied' : outcome === 'held' ? 'ignored' : outcome;
    }
    if (event.event === 'payment.failed') {
      return this.fail(found.tenantId, found.id, entity);
    }
    if (event.event === 'payment.refunded') {
      const outcome = await this.refunded(found.tenantId, found.id, entity);
      // A refund at the aggregator reverses the commission too: its credit note.
      if (outcome === 'applied') await this.commissionInvoices.afterPayment(found.tenantId, found.id);
      return outcome;
    }

    // Everything else - authorized, settlement events - is subscribed to or
    // not at the dashboard and is not acted on here.
    return 'ignored';
  }

  /**
   * What Route says became of a payment's transfer to the school
   * (S2-PAY-07): `transfer.processed` or `transfer.failed`.
   *
   * A failed transfer is money captured from a family that did not reach
   * the school - it is resting with the platform, the one place ADR-0007
   * says it must never rest. It has to be noticed the day it happens, not
   * when a settlement fails to arrive, so it is written onto the payment,
   * audited, logged as an error, and reported every day by the settlement
   * cycle until Route says the transfer went through.
   *
   * Applied once. The status only moves forward - unknown, then failed or
   * processed, and failed to processed when Route retries it - so a replay,
   * or a failure arriving after the success it preceded, changes nothing and
   * says so in the trail.
   */
  private async transferEvent(event: WebhookEvent): Promise<'applied' | 'ignored' | 'unknown'> {
    const transfer = event.payload?.transfer?.entity;
    if (!transfer?.id || !transfer.source) return 'ignored';

    // The source is the order or the captured attempt; Route's documentation
    // shows both, so both are asked, and nothing else is guessed at.
    const found =
      (await this.db.resolvePaymentByRef(PROVIDER, transfer.source)) ??
      (await this.db.resolvePaymentByAttempt(PROVIDER, transfer.source));
    if (!found) {
      this.logger.warn(`Razorpay ${event.event} for unknown source ${transfer.source}`);
      return 'unknown';
    }

    const failed = event.event === 'transfer.failed';
    return this.db.mutateAsTenant(
      { tenantId: found.tenantId, actorLabel: 'Razorpay webhook' },
      async (client, audit) => {
        const { rows } = await client.query<{
          branch_id: string;
          amount_paise: string;
          transfer_account_ref: string | null;
          transfer_status: string | null;
          platform_leg_account_ref: string | null;
          platform_leg_paise: string;
          platform_leg_status: string | null;
        }>(
          `SELECT branch_id, amount_paise, transfer_account_ref, transfer_status,
                  platform_leg_account_ref, platform_leg_paise, platform_leg_status
             FROM payment WHERE id = $1 FOR UPDATE`,
          [found.id],
        );
        const row = rows[0];
        if (!row) {
          audit({
            action: 'payment.transfer_for_missing_row',
            entityType: 'payment',
            entityId: found.id,
            summary: 'A transfer notice arrived for a payment that is no longer there.',
          });
          return 'ignored';
        }

        const facts = {
          transferRef: transfer.id,
          event: event.event,
          sentTo: transfer.recipient,
          amountPaise: transfer.amount,
        };

        /*
         * The commission leg of a network sale (ADR-0015): to the platform
         * account its order named, for the leg's amount. Its outcome is the
         * platform's, kept apart from the seller's transfer_status. A failed
         * one is the platform's own commission still in its parent balance -
         * no school's money - so it is recorded loudly and fails nothing.
         */
        if (
          row.platform_leg_account_ref &&
          row.platform_leg_account_ref === transfer.recipient &&
          Number(transfer.amount) === Number(row.platform_leg_paise)
        ) {
          const next = failed ? 'failed' : 'processed';
          const moves =
            row.platform_leg_status === null || (row.platform_leg_status === 'failed' && !failed);
          if (!moves) {
            audit({
              action: 'payment.platform_leg_replayed',
              entityType: 'payment',
              entityId: found.id,
              branchId: row.branch_id,
              summary: `A notice for the commission leg, already ${row.platform_leg_status}.`,
              after: facts,
            });
            return 'ignored';
          }
          await client.query(
            `UPDATE payment SET platform_leg_status = $2, platform_leg_ref = coalesce(platform_leg_ref, $3)
              WHERE id = $1`,
            [found.id, next, transfer.id],
          );
          if (failed) {
            this.logger.error(`Payment ${found.id}: commission leg ${transfer.id} failed.`);
          }
          audit({
            action: failed ? 'payment.platform_leg_failed' : 'payment.platform_leg_processed',
            entityType: 'payment',
            entityId: found.id,
            branchId: row.branch_id,
            summary: failed
              ? 'The platform’s commission leg did not reach the platform’s linked account.'
              : 'The platform’s commission leg reached the platform’s linked account.',
            after: facts,
          });
          return 'applied';
        }

        /*
         * To an account the order did not name. Not this payment's money
         * arriving at its school, so it is not recorded as the transfer's
         * outcome - it is the misdirection the settlement import also looks
         * for, said here the moment Route says it.
         */
        if (row.transfer_account_ref !== transfer.recipient) {
          this.logger.error(
            `Payment ${found.id}: ${event.event} ${transfer.id} names ${transfer.recipient}, ` +
              `not ${row.transfer_account_ref ?? 'any account'}.`,
          );
          audit({
            action: 'payment.transfer_misdirected',
            entityType: 'payment',
            entityId: found.id,
            branchId: row.branch_id,
            summary: 'The aggregator transferred this payment to an account its order did not name.',
            after: { ...facts, orderNamed: row.transfer_account_ref },
          });
          return 'applied';
        }

        const settled = row.transfer_status === 'reversed' || row.transfer_status === 'not_reversed';
        if (failed) {
          if (row.transfer_status === 'failed' || row.transfer_status === 'processed' || settled) {
            audit({
              action: 'payment.transfer_failure_ignored',
              entityType: 'payment',
              entityId: found.id,
              branchId: row.branch_id,
              summary:
                row.transfer_status === 'failed'
                  ? 'A transfer failure already recorded arrived again.'
                  : `A transfer failure arrived for a transfer already ${row.transfer_status}.`,
              after: facts,
            });
            return 'ignored';
          }
          const reason = transfer.error?.description ?? transfer.error?.reason ?? null;
          await client.query(
            `UPDATE payment
                SET transfer_status = 'failed',
                    transfer_ref = coalesce(transfer_ref, $2),
                    provider_payload = coalesce(provider_payload, '{}'::jsonb) || $3::jsonb
              WHERE id = $1`,
            [found.id, transfer.id, JSON.stringify({ transferFailure: transfer })],
          );
          this.logger.error(
            `Payment ${found.id}: transfer ${transfer.id} to ${transfer.recipient} failed` +
              (reason ? `: ${reason}` : '.'),
          );
          audit({
            action: 'payment.transfer_failed',
            entityType: 'payment',
            entityId: found.id,
            branchId: row.branch_id,
            summary:
              'The transfer of this payment to the school’s linked account failed: the money ' +
              'has not reached the school.',
            after: { ...facts, reason },
          });
          return 'applied';
        }

        if (row.transfer_status === 'processed' || settled) {
          audit({
            action: 'payment.transfer_replayed',
            entityType: 'payment',
            entityId: found.id,
            branchId: row.branch_id,
            summary: `A transfer notice arrived for a transfer already ${row.transfer_status}.`,
            after: facts,
          });
          return 'ignored';
        }
        await client.query(
          `UPDATE payment
              SET transfer_status = 'processed',
                  transfer_ref = coalesce(transfer_ref, $2)
            WHERE id = $1`,
          [found.id, transfer.id],
        );
        audit({
          action: 'payment.transfer_processed',
          entityType: 'payment',
          entityId: found.id,
          branchId: row.branch_id,
          summary:
            row.transfer_status === 'failed'
              ? 'The transfer that had failed has now reached the school’s linked account.'
              : 'The transfer reached the school’s linked account.',
          after: {
            ...facts,
            recovered: row.transfer_status === 'failed',
            // The seller's leg: the payment less any commission leg (ADR-0015).
            ...(Number(transfer.amount) === Number(row.amount_paise) - Number(row.platform_leg_paise)
              ? {}
              : { expectedPaise: Number(row.amount_paise) - Number(row.platform_leg_paise) }),
          },
        });
        return 'applied';
      },
    );
  }

  private async capture(
    tenantId: string,
    paymentId: string,
    entity: RazorpayPaymentEntity,
  ): Promise<'applied' | 'ignored' | 'refunded' | 'held'> {
    return this.db.mutateAsTenant(
      { tenantId, actorLabel: 'Razorpay webhook' },
      async (client, audit) => {
        /*
         * The bill first, then the payment: the order start() takes them in,
         * so a capture and a new checkout on one bill queue rather than
         * deadlock. A payment's bill never changes, so reading which it is
         * before either lock is safe.
         */
        const { rows: bill } = await client.query<{ invoice_id: string | null }>(
          'SELECT invoice_id FROM payment WHERE id = $1',
          [paymentId],
        );
        const invoiceId = bill[0]?.invoice_id ?? null;
        const owed = invoiceId ? await owedOn(client, invoiceId, { excluding: paymentId }) : null;

        const { rows } = await client.query<{
          status: string;
          amount_paise: string;
          branch_id: string;
          mandate_id: string | null;
          course_order_id: string | null;
          donation_id: string | null;
          transfer_account_ref: string | null;
        }>(
          `SELECT status, amount_paise, branch_id, mandate_id, course_order_id, donation_id, transfer_account_ref
             FROM payment WHERE id = $1 FOR UPDATE`,
          [paymentId],
        );
        const row = rows[0];
        if (!row) {
          // Defensive: the order lookup already proved it exists, so
          // this means it was deleted between the two. Recorded because
          // `mutate` will not commit a transaction that says nothing,
          // and because a vanishing payment is worth a line.
          audit({
            action: 'payment.capture_for_missing_row',
            entityType: 'payment',
            entityId: paymentId,
            summary: 'A capture arrived for a payment that is no longer there.',
          });
          return 'ignored';
        }

        // Already done. Razorpay retries a webhook until it is answered
        // with a 2xx, and the same capture arriving twice must not be a
        // second anything.
        if (row.status === 'succeeded') {
          audit({
            action: 'payment.capture_replayed',
            entityType: 'payment',
            entityId: paymentId,
            summary: 'A capture already recorded arrived again.',
          });
          return 'ignored';
        }

        /*
         * Nor may a capture replayed after a refund un-refund it.
         *
         * Before course refunds nothing set a payment to 'refunded', so this
         * could not arise; now it can, and a late capture would otherwise
         * mark returned money as received.
         */
        if (row.status === 'refunded') {
          audit({
            action: 'payment.capture_after_refund',
            entityType: 'payment',
            entityId: paymentId,
            summary: 'A capture arrived for a payment that has already been refunded.',
          });
          return 'ignored';
        }

        /*
         * The amount is checked, and a mismatch stops here.
         *
         * A partial capture, or an order amended at the dashboard, would
         * otherwise credit an invoice with money that did not arrive.
         * The payment stays pending and a person is told: resolving this
         * by overwriting one number with the other is how a ledger stops
         * being evidence.
         */
        if (Number(entity.amount) !== Number(row.amount_paise)) {
          this.logger.error(
            `Payment ${paymentId}: captured ${entity.amount} against ${row.amount_paise} asked`,
          );
          audit({
            action: 'payment.amount_mismatch',
            entityType: 'payment',
            entityId: paymentId,
            summary: `Captured ${rupees(Number(entity.amount))}, asked ${rupees(Number(row.amount_paise))}`,
            after: { captured: entity.amount, expected: row.amount_paise, razorpayId: entity.id },
          });
          return 'ignored';
        }

        /*
         * A bill is paid once (S2-PAY-11). Money for a bill that no longer
         * owes it - paid meanwhile through another checkout, by an order
         * older than the live window, or voided - is not credited: crediting
         * it would mark a family paid twice and leave the school holding
         * money nobody asked for. It goes back, whole, at once.
         */
        if (owed) {
          const owing = owed.status === 'void' ? 0 : owed.outstandingPaise;
          if (Number(entity.amount) > owing) {
            return this.returnOverpayment(client, audit, {
              paymentId,
              entity,
              owingPaise: owing,
              invoiceNumber: owed.number,
              branchId: row.branch_id,
              transferAccountRef: row.transfer_account_ref,
            });
          }
        }

        // A fee payment is given its receipt number by this same statement:
        // the payment_receipt_number trigger (0316) numbers it from the
        // campus's gapless series as it becomes succeeded.
        const captured = await client.query<{ receipt_no: string | null }>(
          `UPDATE payment
              SET status = 'succeeded',
                  paid_at = now(),
                  method = $2,
                  provider_payload = coalesce(provider_payload, '{}'::jsonb) || $3::jsonb
            WHERE id = $1
        RETURNING receipt_no`,
          [paymentId, methodOf(entity.method), JSON.stringify({ capture: entity })],
        );
        const receiptNo = captured.rows[0]?.receipt_no ?? null;

        // Nothing here credits the invoice. A trigger recomputes its
        // totals from payments whose status is 'succeeded', so the line
        // above is the credit. Adding to paid_paise as well would count
        // the money twice.

        audit({
          action: 'payment.captured',
          entityType: 'payment',
          entityId: paymentId,
          summary: `${rupees(Number(entity.amount))} received${receiptNo ? `, receipt ${receiptNo}` : ''}`,
          after: { razorpayId: entity.id, method: entity.method, receiptNo },
        });

        /*
         * A captured registration is also an authorisation.
         *
         * The rupee and the token arrive as one event, and this is where
         * a mandate becomes usable. In the same transaction on purpose:
         * the charge that proves the account works and the authorisation
         * it proves are one fact, and committing either alone leaves a
         * mandate nobody paid for or a payment that bought nothing.
         *
         * Nothing else can activate a mandate - not the console, not the
         * parent's browser saying it went well. Only a signed webhook
         * carrying a token.
         */
        if (row.mandate_id && entity.token_id) {
          await this.mandates.activateWithin(client, audit, row.mandate_id, entity.token_id);
        }

        /*
         * A captured course order is also an entitlement, for the same
         * reason: the money and the right it buys are one fact, committed
         * together or not at all. The invoice is numbered here too, from the
         * gapless counter, so a capture that rolls back hands its number to
         * the next one rather than leaving a hole in the register.
         */
        if (row.course_order_id) {
          await this.courseSales.fulfilWithin(client, audit, row.course_order_id);
        }

        /*
         * A captured donation is also its receipt (S4-API-10): numbered from
         * the gap-free series in this transaction, so a capture that rolls
         * back gives the number to the next receipt. A replayed capture
         * stopped above, before anything here, so it cannot make a second.
         */
        if (row.donation_id) {
          await receiptDonationWithin(client, audit, row.donation_id, 'Razorpay webhook');
        }

        return 'applied';
      },
    );
  }

  /**
   * A capture beyond what its bill owes, returned rather than credited
   * (S2-PAY-11).
   *
   * Refunded in full at the aggregator, from the school's linked account the
   * transfer went to, and only then marked refunded here - the order
   * refundWithin keeps, so nothing here claims money went back that did not.
   * The family pays what is left, if anything, through a fresh checkout.
   *
   * When the refund cannot be made - the aggregator unreachable, or a
   * payment with no transfer to reverse - the payment is held for the
   * office: it stays pending and uncredited, with the capture on record and
   * an audit row saying why, and the reconcile pass meets it again. Never
   * credited, and never dropped without a word.
   */
  private async returnOverpayment(
    client: PoolClient,
    audit: AuditRecorder,
    input: {
      paymentId: string;
      entity: RazorpayPaymentEntity;
      owingPaise: number;
      invoiceNumber: string;
      branchId: string;
      transferAccountRef: string | null;
    },
  ): Promise<'refunded' | 'held'> {
    const { paymentId, entity } = input;
    const amount = Number(entity.amount);
    const why =
      input.owingPaise > 0
        ? `${rupees(amount)} arrived for ${input.invoiceNumber}, which owed ${rupees(input.owingPaise)}`
        : `${rupees(amount)} arrived for ${input.invoiceNumber}, which owed nothing`;

    let refund: RazorpayRefund | null = null;
    let failure: string | null = null;
    if (!input.transferAccountRef) {
      failure = 'No transfer to the school’s linked account to reverse.';
    } else {
      try {
        refund = await this.razorpay.refundPayment({
          paymentId: entity.id,
          amountPaise: amount,
          notes: { reason: 'overpaid', invoice: input.invoiceNumber, paymentId },
        });
      } catch (error) {
        failure = (error as Error).message;
      }
    }

    if (refund) {
      await client.query(
        `UPDATE payment
            SET status = 'refunded',
                escrow_state = 'refunded',
                paid_at = now(),
                method = $2,
                provider_payload = coalesce(provider_payload, '{}'::jsonb) || $3::jsonb
          WHERE id = $1`,
        [paymentId, methodOf(entity.method), JSON.stringify({ capture: entity, refund })],
      );
      audit({
        action: 'payment.overpaid_refunded',
        entityType: 'payment',
        entityId: paymentId,
        branchId: input.branchId,
        summary: `${why}; returned in full`,
        after: {
          razorpayId: entity.id,
          refundId: refund.id,
          owingPaise: input.owingPaise,
          transferReversedFrom: input.transferAccountRef,
        },
      });
      return 'refunded';
    }

    this.logger.error(`Payment ${paymentId}: ${why}, and could not be returned: ${failure}`);
    await client.query(
      `UPDATE payment
          SET provider_payload = coalesce(provider_payload, '{}'::jsonb) || $2::jsonb
        WHERE id = $1`,
      [paymentId, JSON.stringify({ capture: entity, overpaid: { owingPaise: input.owingPaise } })],
    );
    audit({
      action: 'payment.overpaid_held',
      entityType: 'payment',
      entityId: paymentId,
      branchId: input.branchId,
      summary: `${why}; held for the office, not credited`,
      after: { razorpayId: entity.id, owingPaise: input.owingPaise, refundFailed: failure },
    });
    return 'held';
  }

  private async fail(
    tenantId: string,
    paymentId: string,
    entity: RazorpayPaymentEntity,
  ): Promise<'applied' | 'ignored'> {
    return this.db.mutateAsTenant(
      { tenantId, actorLabel: 'Razorpay webhook' },
      async (client, audit) => {
        const { rows } = await client.query<{
          status: string;
          course_order_id: string | null;
          donation_id: string | null;
        }>(
          'SELECT status, course_order_id, donation_id FROM payment WHERE id = $1 FOR UPDATE',
          [paymentId],
        );
        const row = rows[0];

        /*
         * A captured payment is never marked failed by a later event.
         *
         * Razorpay's ordering is not guaranteed, and a failed attempt
         * against an order that later succeeded would otherwise undo the
         * capture and un-credit the invoice.
         *
         * Recorded rather than dropped: a failure arriving after a
         * capture is exactly the thing somebody investigating a
         * disputed payment wants to find in the trail. `mutate` refuses
         * to commit a transaction that describes nothing, which is what
         * caught this being a silent return.
         */
        if (!row || row.status !== 'pending') {
          audit({
            action: 'payment.failure_after_decision',
            entityType: 'payment',
            entityId: paymentId,
            summary: `A failure arrived for a payment already ${row?.status ?? 'gone'}.`,
            after: { razorpayId: entity.id, ignored: true },
          });
          return 'ignored';
        }

        await client.query(
          `UPDATE payment
              SET status = 'failed',
                  provider_payload = coalesce(provider_payload, '{}'::jsonb) || $2::jsonb
            WHERE id = $1`,
          [paymentId, JSON.stringify({ failure: entity })],
        );

        audit({
          action: 'payment.failed',
          entityType: 'payment',
          entityId: paymentId,
          summary: entity.error_description ?? 'The attempt did not go through.',
          after: { razorpayId: entity.id },
        });

        if (row.course_order_id) {
          await this.courseSales.failWithin(client, audit, row.course_order_id);
        }
        if (row.donation_id) await failDonationWithin(client, audit, row.donation_id);

        return 'applied';
      },
    );
  }

  /**
   * A refund made at the aggregator rather than through this API.
   *
   * A course order is acted on only when the whole amount went back: that
   * is the one case where a refund takes something away - the seats it
   * bought - and a refund issued from Razorpay's dashboard must not leave a
   * family holding a course they were paid back for.
   *
   * A fee payment's refund is noticed and not acted on (S2-PAY-07): it is
   * written onto the payment and audited, and the bill is left as it was.
   * Whether money returned at the dashboard un-pays a bill is the school's
   * to decide, and a ledger adjusted by a webhook is not evidence.
   *
   * Either way, a refund issued at the dashboard reverses the school's
   * transfer only if whoever issued it asked for that, and this webhook
   * cannot tell. The settlement import asks Route about every refunded
   * payment's transfer, and one left standing - the family repaid out of the
   * platform's balance while the school keeps the fee - is reported every
   * day until it is put right.
   */
  private async refunded(
    tenantId: string,
    paymentId: string,
    entity: RazorpayPaymentEntity,
  ): Promise<'applied' | 'ignored'> {
    const owner = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ course_order_id: string | null; donation_id: string | null }>(
        'SELECT course_order_id, donation_id FROM payment WHERE id = $1',
        [paymentId],
      );
      return rows[0] ?? null;
    });
    if (owner?.donation_id) return this.refundedDonation(tenantId, paymentId, owner.donation_id, entity);
    const courseOrderId = owner?.course_order_id ?? null;
    if (!courseOrderId) return this.refundedElsewhere(tenantId, paymentId, entity);

    return this.db.mutateAsTenant(
      { tenantId, actorLabel: 'Razorpay webhook' },
      async (client, audit) => {
        const { rows } = await client.query<{ status: string; amount_paise: string }>(
          'SELECT status, amount_paise FROM payment WHERE id = $1 FOR UPDATE',
          [paymentId],
        );
        const row = rows[0];
        const full =
          row !== undefined && Number(entity.amount_refunded ?? 0) >= Number(row.amount_paise);

        if (!row || row.status !== 'succeeded' || !full) {
          audit({
            action: 'payment.refund_not_applied',
            entityType: 'payment',
            entityId: paymentId,
            summary:
              row && row.status === 'succeeded'
                ? 'A partial refund arrived; the seats it bought are left as they are.'
                : `A refund arrived for a payment already ${row?.status ?? 'gone'}.`,
            after: { razorpayId: entity.id, amountRefunded: entity.amount_refunded ?? null },
          });
          return 'ignored';
        }

        await client.query(
          `UPDATE payment
              SET status = 'refunded',
                  escrow_state = 'refunded',
                  provider_payload = coalesce(provider_payload, '{}'::jsonb) || $2::jsonb
            WHERE id = $1`,
          [paymentId, JSON.stringify({ refunded: entity })],
        );
        audit({
          action: 'payment.refunded',
          entityType: 'payment',
          entityId: paymentId,
          summary: `${rupees(Number(row.amount_paise))} returned at the aggregator`,
          after: { razorpayId: entity.id },
        });

        await this.courseSales.refundedWithin(client, audit, courseOrderId, {
          reason: 'Refunded at the payment aggregator',
          byUserId: null,
          providerRefundRef: null,
        });
        return 'applied';
      },
    );
  }

  /**
   * A donation refunded at the aggregator (S4-API-10). Returned in full, the
   * donor no longer gave it, so its receipt is cancelled with a note saying
   * where the refund was made - and keeps its number in the register. A
   * partial refund is recorded and moves nothing: a receipt for part of a
   * gift is the school's to reissue, not a webhook's.
   */
  private async refundedDonation(
    tenantId: string,
    paymentId: string,
    donationId: string,
    entity: RazorpayPaymentEntity,
  ): Promise<'applied' | 'ignored'> {
    return this.db.mutateAsTenant(
      { tenantId, actorLabel: 'Razorpay webhook' },
      async (client, audit) => {
        const { rows } = await client.query<{ status: string; amount_paise: string; branch_id: string }>(
          'SELECT status, amount_paise, branch_id FROM payment WHERE id = $1 FOR UPDATE',
          [paymentId],
        );
        const row = rows[0];
        const full = row !== undefined && Number(entity.amount_refunded ?? 0) >= Number(row.amount_paise);
        if (!row || row.status !== 'succeeded' || !full) {
          audit({
            action: 'payment.refund_not_applied',
            entityType: 'payment',
            entityId: paymentId,
            branchId: row?.branch_id,
            summary:
              row && row.status === 'succeeded'
                ? 'A partial refund of a donation arrived; its receipt is left as it is for the school to decide.'
                : `A refund arrived for a donation payment already ${row?.status ?? 'gone'}.`,
            after: { razorpayId: entity.id, amountRefunded: entity.amount_refunded ?? null },
          });
          return 'ignored';
        }
        await client.query(
          `UPDATE payment
              SET status = 'refunded',
                  escrow_state = 'refunded',
                  provider_payload = coalesce(provider_payload, '{}'::jsonb) || $2::jsonb
            WHERE id = $1`,
          [paymentId, JSON.stringify({ refunded: entity })],
        );
        audit({
          action: 'payment.refunded',
          entityType: 'payment',
          entityId: paymentId,
          branchId: row.branch_id,
          summary: `${rupees(Number(row.amount_paise))} returned at the aggregator`,
          after: { razorpayId: entity.id },
        });
        await refundDonationWithin(client, audit, donationId, {
          note: 'Refunded in full at the payment aggregator.',
          by: 'Razorpay webhook',
        });
        return 'applied';
      },
    );
  }

  /**
   * A refund of a payment that is not a course order, made at the
   * aggregator: recorded, and nothing else moved (S2-PAY-07).
   *
   * Once per amount. Razorpay sends the event again for a second partial
   * refund with a larger `amount_refunded`, which is new and recorded; the
   * same amount again is a replay.
   */
  private async refundedElsewhere(
    tenantId: string,
    paymentId: string,
    entity: RazorpayPaymentEntity,
  ): Promise<'applied' | 'ignored'> {
    return this.db.mutateAsTenant(
      { tenantId, actorLabel: 'Razorpay webhook' },
      async (client, audit) => {
        const { rows } = await client.query<{
          status: string;
          branch_id: string;
          amount_paise: string;
          recorded: string | null;
        }>(
          `SELECT status, branch_id, amount_paise,
                  provider_payload -> 'refundedAtAggregator' ->> 'amountRefunded' AS recorded
             FROM payment WHERE id = $1 FOR UPDATE`,
          [paymentId],
        );
        const row = rows[0];
        const refunded = Number(entity.amount_refunded ?? 0);

        // Refunded by this API (an overpayment returned), or already heard.
        if (
          !row ||
          row.status === 'refunded' ||
          refunded <= 0 ||
          (row.recorded !== null && Number(row.recorded) >= refunded)
        ) {
          audit({
            action: 'payment.refund_not_applied',
            entityType: 'payment',
            entityId: paymentId,
            branchId: row?.branch_id,
            summary:
              row?.status === 'refunded'
                ? 'A refund notice arrived for a payment this school already refunded.'
                : 'A refund notice already recorded arrived again.',
            after: { razorpayId: entity.id, amountRefunded: entity.amount_refunded ?? null },
          });
          return 'ignored';
        }

        /*
         * A transfer already confirmed taken back is asked about again: a
         * second partial refund needs a second reversal, and the import
         * only asks about transfers not yet confirmed reversed.
         */
        await client.query(
          `UPDATE payment
              SET provider_payload = coalesce(provider_payload, '{}'::jsonb) || $2::jsonb,
                  transfer_status = CASE WHEN transfer_status = 'reversed' THEN 'processed'
                                         ELSE transfer_status END
            WHERE id = $1`,
          [
            paymentId,
            JSON.stringify({
              refundedAtAggregator: { razorpayId: entity.id, amountRefunded: refunded },
            }),
          ],
        );
        this.logger.warn(
          `Payment ${paymentId}: ${refunded} paise refunded at the aggregator, not through this API.`,
        );
        audit({
          action: 'payment.refunded_at_aggregator',
          entityType: 'payment',
          entityId: paymentId,
          branchId: row.branch_id,
          summary:
            `${rupees(refunded)} of ${rupees(Number(row.amount_paise))} was refunded at the ` +
            'payment aggregator. Nothing here was changed; check the bill.',
          after: { razorpayId: entity.id, amountRefunded: refunded, status: row.status },
        });
        return 'applied';
      },
    );
  }

  /**
   * Which tenant an order belongs to, without a tenant context.
   *
   * A webhook arrives with no token and no school, so this is the one
   * lookup in this module that crosses tenants - by a Razorpay order id,
   * which is opaque, unguessable and unique across the platform. The
   * value it returns is the tenant every subsequent statement is scoped
   * to.
   */
  private async findByOrder(orderId: string): Promise<{ id: string; tenantId: string } | null> {
    return this.db.resolvePaymentByRef(PROVIDER, orderId);
  }

  async get(id: string): Promise<PaymentRecord> {
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>(`SELECT ${COLUMNS} FROM payment WHERE id = $1`, [
        id,
      ]);
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such payment.');
    return toRecord(row);
  }

  /**
   * Ask the aggregator about everything that has been pending too long.
   *
   * The whole point is that our record can be behind theirs and never
   * ahead of it: money arrives at Razorpay first. So this only ever
   * moves a payment forward, and where the two disagree about an amount
   * it moves nothing and says so.
   */
  async reconcile(tenantId: string, olderThanMinutes = 30): Promise<ReconcileResult> {
    const stale = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string; provider_ref: string; amount_paise: string }>(
        `SELECT id, provider_ref, amount_paise
           FROM payment
          WHERE status = 'pending'
            AND provider = $1
            AND provider_ref IS NOT NULL
            AND created_at < now() - ($2 || ' minutes')::interval
          ORDER BY created_at`,
        [PROVIDER, String(olderThanMinutes)],
      );
      return rows;
    });

    const result: ReconcileResult = {
      checked: stale.length,
      settled: 0,
      failed: 0,
      mismatched: 0,
      stillPending: 0,
      needsAttention: [],
    };

    /*
     * Rows whose order never came back (S2-PAY-06): the process died while
     * the aggregator was being asked. Nobody holds an order for them, so
     * nobody can pay them; they are closed, so the list of what is open is
     * true. Past the window in which a call could still be answering.
     */
    const orderless = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string; branch_id: string }>(
        `SELECT id, branch_id
           FROM payment
          WHERE status = 'pending'
            AND provider = $1
            AND provider_ref IS NULL
            AND created_at < now() - make_interval(secs => $2)
          ORDER BY created_at`,
        [PROVIDER, ORDERLESS_LIVE_SECONDS],
      );
      return rows;
    });
    for (const row of orderless) {
      await this.orderFailed(
        row.id,
        row.branch_id,
        new Error('No order was ever recorded for it; closed by reconciliation.'),
      );
      result.checked += 1;
      result.failed += 1;
    }

    for (const row of stale) {
      let attempts: RazorpayPayment[];
      try {
        attempts = await this.razorpay.paymentsForOrder(row.provider_ref);
      } catch (error) {
        // One unreachable order does not abandon the rest of the run.
        this.logger.warn(`Reconcile ${row.id}: ${(error as Error).message}`);
        result.stillPending += 1;
        continue;
      }

      const captured = attempts.find((a) => a.status === 'captured');
      if (captured) {
        if (Number(captured.amount) !== Number(row.amount_paise)) {
          result.mismatched += 1;
          result.needsAttention.push(row.id);
          continue;
        }
        const outcome = await this.capture(tenantId, row.id, asEntity(captured));
        if (outcome === 'applied') {
          result.settled += 1;
          void this.notifications.paymentCaptured(tenantId, row.id);
        }
        // More than its bill owed: returned, or held for a person (S2-PAY-11).
        if (outcome === 'refunded' || outcome === 'held') result.needsAttention.push(row.id);
        if (outcome === 'held') result.stillPending += 1;
        continue;
      }

      if (attempts.length > 0 && attempts.every((a) => a.status === 'failed')) {
        const last = attempts[0];
        if (last) await this.fail(tenantId, row.id, asEntity(last));
        result.failed += 1;
        continue;
      }

      result.stillPending += 1;
    }

    return result;
  }
}

/** The shape Razorpay posts. Only the fields this service reads. */
export interface RazorpayPaymentEntity {
  id: string;
  order_id: string | null;
  amount: number;
  status: string;
  method?: string | undefined;
  /**
   * Present on a payment that registered a mandate, and on nothing else.
   * It is the standing authorisation: everything AutoPay later charges is
   * charged against this.
   */
  token_id?: string | null | undefined;
  error_description?: string | null | undefined;
  /** In paise. Present on a refunded payment: how much of it went back. */
  amount_refunded?: number | undefined;
}

export interface WebhookEvent {
  event: string;
  payload?:
    | {
        payment?: { entity?: RazorpayPaymentEntity } | undefined;
        /** On `transfer.*` events (S2-PAY-07). */
        transfer?: { entity?: RazorpayTransfer } | undefined;
      }
    | undefined;
}

const asEntity = (payment: RazorpayPayment): RazorpayPaymentEntity => ({
  id: payment.id,
  order_id: payment.order_id,
  amount: payment.amount,
  status: payment.status,
  ...(payment.method === undefined ? {} : { method: payment.method }),
});

/**
 * Razorpay's method names onto the ones this schema allows.
 *
 * `payment_method_known` is a CHECK, so an unrecognised value would
 * abort the transaction and lose a capture. Anything unfamiliar is
 * recorded as the family of payment it plainly is rather than refused -
 * the exact instrument is in `provider_payload` either way.
 */
function methodOf(method: string | undefined): string {
  switch (method) {
    case 'upi':
    case 'card':
    case 'netbanking':
      return method;
    case 'wallet':
    case 'emi':
    case 'paylater':
      return 'card';
    case 'bank_transfer':
      return 'bank_transfer';
    default:
      return 'upi';
  }
}

const COLUMNS = `id, invoice_id, mandate_id, amount_paise, status, escrow_state, method, provider,
                 provider_ref, paid_at, settled_at, transfer_status`;

interface Row {
  id: string;
  invoice_id: string | null;
  mandate_id: string | null;
  amount_paise: string;
  status: string;
  escrow_state: string;
  method: string;
  provider: string | null;
  provider_ref: string | null;
  paid_at: Date | null;
  settled_at: Date | null;
  transfer_status: string | null;
}

function toRecord(row: Row): PaymentRecord {
  const paise = Number(row.amount_paise);
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    mandateId: row.mandate_id,
    amountPaise: paise,
    amount: rupees(paise),
    status: row.status,
    escrowState: row.escrow_state,
    method: row.method,
    provider: row.provider,
    providerRef: row.provider_ref,
    paidAt: row.paid_at?.toISOString() ?? null,
    settledAt: row.settled_at?.toISOString() ?? null,
    transferStatus: row.transfer_status,
  };
}
