import { Injectable, Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { rupees } from '../finance/finance.service';
import { recordDiscussionSeats } from '../chat/course-discussion';
import { creatorKycBlock } from './creator-kyc-gate';

/**
 * What happens to a course order when the money moves.
 *
 * Every method here runs inside a transaction somebody else opened - the
 * webhook's capture, the settlement import's matching, a person's refund -
 * and takes that transaction's client and audit recorder. That is the point:
 * the payment turning to 'succeeded' and the entitlement being granted are
 * one fact, exactly as a captured registration and an active mandate are, and
 * committing either alone would leave a family charged for nothing or holding
 * a course nobody paid for.
 *
 * Nothing here talks to the aggregator. Whether money arrived, settled or was
 * returned is decided by the payment path; this only follows it.
 */
@Injectable()
export class CourseSalesService {
  private readonly logger = new Logger(CourseSalesService.name);

  /**
   * Money arrived: invoice it, grant the seats, hold the creator's share.
   *
   * Idempotent on the order's own status. A capture replayed after the order
   * is paid - or after it was refunded - grants nothing a second time and
   * numbers no second invoice; it is recorded and left alone.
   */
  async fulfilWithin(client: PoolClient, audit: AuditRecorder, orderId: string): Promise<void> {
    const { rows } = await client.query<OrderRow>(
      `SELECT ${ORDER_COLUMNS} FROM course_order WHERE id = $1 FOR UPDATE`,
      [orderId],
    );
    const order = rows[0];
    if (!order) {
      audit({
        action: 'course_order.capture_for_missing_order',
        entityType: 'course_order',
        entityId: orderId,
        summary: 'A capture arrived for a course order that is not there.',
      });
      return;
    }

    if (order.status === 'paid' || order.status === 'refunded') {
      audit({
        action: 'course_order.capture_replayed',
        entityType: 'course_order',
        entityId: orderId,
        branchId: order.branch_id,
        summary: `A capture arrived for an order already ${order.status}.`,
      });
      return;
    }

    const invoice = await this.allocateInvoiceNumber(client, order);

    // The supplier's GSTIN and the place of supply were taken when the order
    // was opened; 0054's trigger fills them for an order opened before it,
    // and refuses to number a taxable one that has neither (S3-API-19).
    const issued = await client.query<{ supplier_gstin: string | null; place_of_supply: string | null }>(
      `UPDATE course_order
          SET status = 'paid',
              paid_at = now(),
              split_state = 'held',
              series_id = $2,
              serial = $3,
              invoice_number = $4,
              invoiced_on = (now() AT TIME ZONE 'Asia/Kolkata')::date
        WHERE id = $1
        RETURNING supplier_gstin, place_of_supply`,
      [orderId, invoice.seriesId, invoice.serial, invoice.number],
    );
    const particulars = issued.rows[0];

    const granted = await this.grant(client, order);

    audit({
      action: 'course_order.paid',
      entityType: 'course_order',
      entityId: orderId,
      branchId: order.branch_id,
      summary:
        `${rupees(Number(order.total_paise))} received for ${order.seats} ` +
        `seat${order.seats === 1 ? '' : 's'}; ` +
        `${order.supplier_unregistered ? 'bill of supply' : 'tax invoice'} ${invoice.number}`,
      after: {
        invoiceNumber: invoice.number,
        ...(order.supplier_unregistered ? { documentKind: 'bill_of_supply', supplierUnregistered: true } : {}),
        supplierGstin: particulars?.supplier_gstin ?? null,
        placeOfSupply: particulars?.place_of_supply ?? null,
        pricePaise: Number(order.price_paise),
        taxPaise: Number(order.tax_paise),
        totalPaise: Number(order.total_paise),
        creatorPaise: Number(order.creator_paise),
        schoolPaise: Number(order.school_paise),
        ...commissionFacts(order),
        splitState: 'held',
      },
    });

    audit({
      action: 'course_entitlement.granted',
      entityType: 'course_order',
      entityId: orderId,
      branchId: order.branch_id,
      summary:
        `${granted.granted} granted` +
        (granted.alreadyHeld ? `, ${granted.alreadyHeld} already held the course` : ''),
      after: granted,
    });

    // A seat on the course is a seat in its discussion, if it has one (0052).
    await recordDiscussionSeats(
      client,
      audit,
      { entityType: 'course', entityId: order.course_id, branchId: order.branch_id },
      `payment for order ${orderId}`,
    );

    /*
     * A creator whose KYC lapsed after the learner's order reached the
     * aggregator (S4-PAY-04). The checkout refuses up to the moment the order
     * is handed out (PaymentsService.placeOrder); after that the learner can
     * still pay it. The money is captured and must not be lost, and the
     * order's transfer already names the creator's own linked account, so it
     * went nowhere of the platform's - but whether it should stand is a
     * person's decision, so it is said loudly in the creator's trail.
     */
    const lapsed = await creatorKycBlock(client);
    if (lapsed) {
      audit({
        action: 'course_order.paid_while_creator_kyc_lapsed',
        entityType: 'course_order',
        entityId: orderId,
        branchId: order.branch_id,
        summary: `Paid while the creator’s KYC is ${lapsed}; review for a refund`,
        after: { kycState: lapsed, totalPaise: Number(order.total_paise) },
      });
      this.logger.warn(`Course order ${orderId} was paid while its creator's KYC is ${lapsed}.`);
    }

    if (granted.alreadyHeld) {
      /*
       * Paid for somebody who already has it. Two orders opened in two tabs,
       * or a parent buying what the school bought for the class the same day.
       * The money arrived and is not refused - refusing would lose a capture -
       * but a seat was paid for twice, and that is a refund a person decides.
       */
      this.logger.warn(
        `Course order ${orderId}: ${granted.alreadyHeld} seats were already held; review for a refund.`,
      );
    }
  }

  /**
   * The attempt did not go through. Nothing is granted, and nothing ever was.
   *
   * Only a pending order moves. A failure arriving after a capture must not
   * undo it - the same rule the payment row follows, for the same reason:
   * the aggregator's ordering is not guaranteed.
   */
  async failWithin(client: PoolClient, audit: AuditRecorder, orderId: string): Promise<void> {
    const { rows } = await client.query<{ status: string; branch_id: string }>(
      'SELECT status, branch_id FROM course_order WHERE id = $1 FOR UPDATE',
      [orderId],
    );
    const order = rows[0];
    if (!order || order.status !== 'pending') {
      audit({
        action: 'course_order.failure_after_decision',
        entityType: 'course_order',
        entityId: orderId,
        branchId: order?.branch_id,
        summary: `A failure arrived for an order already ${order?.status ?? 'gone'}.`,
      });
      return;
    }

    await client.query("UPDATE course_order SET status = 'failed' WHERE id = $1", [orderId]);
    audit({
      action: 'course_order.failed',
      entityType: 'course_order',
      entityId: orderId,
      branchId: order.branch_id,
      summary: 'The payment did not go through, so no seat was granted.',
    });
  }

  /**
   * The money went back: revoke every seat and reverse the creator's share.
   *
   * Returns false, having recorded why, when the order is not paid - a refund
   * webhook replayed after the explicit refund already did this.
   */
  async refundedWithin(
    client: PoolClient,
    audit: AuditRecorder,
    orderId: string,
    refund: { reason: string; byUserId: string | null; providerRefundRef: string | null },
  ): Promise<boolean> {
    const { rows } = await client.query<OrderRow>(
      `SELECT ${ORDER_COLUMNS} FROM course_order WHERE id = $1 FOR UPDATE`,
      [orderId],
    );
    const order = rows[0];
    if (!order || order.status !== 'paid') {
      audit({
        action: 'course_order.refund_replayed',
        entityType: 'course_order',
        entityId: orderId,
        branchId: order?.branch_id,
        summary: `A refund arrived for an order already ${order?.status ?? 'gone'}.`,
      });
      return false;
    }

    await client.query(
      `UPDATE course_order
          SET status = 'refunded',
              split_state = 'reversed',
              refunded_at = now(),
              refund_reason = $2,
              refunded_by_user_id = $3,
              provider_refund_ref = $4
        WHERE id = $1`,
      [orderId, refund.reason, refund.byUserId, refund.providerRefundRef],
    );

    const revoked = await client.query(
      `UPDATE course_entitlement
          SET status = 'revoked', revoked_at = now(), revoke_reason = $2
        WHERE order_id = $1 AND status = 'active'`,
      [orderId, `Refunded: ${refund.reason}`],
    );

    audit({
      action: 'course_order.refunded',
      entityType: 'course_order',
      entityId: orderId,
      branchId: order.branch_id,
      reason: refund.reason,
      summary:
        `${rupees(Number(order.total_paise))} refunded against ${order.invoice_number}; ` +
        `${revoked.rowCount ?? 0} seat${revoked.rowCount === 1 ? '' : 's'} revoked`,
      before: { status: 'paid', splitState: order.split_state },
      after: {
        status: 'refunded',
        splitState: 'reversed',
        // What is no longer owed to the creator, said in so many words: the
        // payout screen is read by the person who will ask where it went.
        creatorPaiseReversed: Number(order.creator_paise),
        schoolPaiseReversed: Number(order.school_paise),
        // The platform's commission leg went back too (reverse_all, ADR-0015).
        ...(Number(order.commission_paise) + Number(order.commission_tax_paise) > 0
          ? {
              commissionPaiseReversed: Number(order.commission_paise),
              commissionTaxPaiseReversed: Number(order.commission_tax_paise),
            }
          : {}),
        providerRefundRef: refund.providerRefundRef,
      },
    });

    audit({
      action: 'course_entitlement.revoked',
      entityType: 'course_order',
      entityId: orderId,
      branchId: order.branch_id,
      reason: refund.reason,
      summary: `${revoked.rowCount ?? 0} revoked by a refund`,
      after: { revoked: revoked.rowCount ?? 0 },
    });

    // A tax invoice is reversed by the seller's credit note, in this same
    // transaction, whatever kind of sale it was - a network sale (S3-API-51)
    // or the school's own to its families (S2-PAY-17) - and whichever path
    // refunded it: finance, the buyer's request, Realtime Schools's decision, or the
    // aggregator's notice. An exempt sale was billed on a bill of supply,
    // which charged no tax, so it has nothing to credit (0118); the refund
    // itself is the record, and its audit row says so.
    if (creditNoteDue(order)) {
      await this.creditNoteWithin(client, audit, order, refund.reason);
    } else if (order.invoice_number) {
      audit({
        action: 'course_credit_note.not_required',
        entityType: 'course_order',
        entityId: orderId,
        branchId: order.branch_id,
        summary:
          `No credit note: ${order.invoice_number} is a bill of supply - ` +
          (order.supplier_unregistered ? 'an unregistered creator’s sale' : 'an exempt sale') +
          ' - which charged no tax to reverse',
        after: {
          againstInvoiceNumber: order.invoice_number,
          gstRateBp: order.gst_rate_bp,
          supplierUnregistered: order.supplier_unregistered,
        },
      });
    }

    // Each revoked seat ends the child's seat in the course discussion (0052),
    // unless an enrolment still puts them on the course.
    await recordDiscussionSeats(
      client,
      audit,
      { entityType: 'course', entityId: order.course_id, branchId: order.branch_id },
      `the refund of order ${orderId}`,
    );

    return true;
  }

  /**
   * The payment reached the school: the creator's share is now owed.
   *
   * Called by settlement matching for every payment it places in a payout. A
   * payment that pays no course order changes nothing here.
   */
  async settledWithin(client: PoolClient, paymentId: string): Promise<number> {
    const { rowCount } = await client.query(
      `UPDATE course_order o
          SET split_state = 'owed', split_settled_at = now()
         FROM payment p
        WHERE p.id = $1
          AND p.course_order_id = o.id
          AND o.split_state = 'held'`,
      [paymentId],
    );
    return rowCount ?? 0;
  }

  // ------------------------------------------------------------- internals

  /**
   * The GST credit note reversing a refunded sale's tax invoice (0110, 0118,
   * CGST section 34): a network sale's or the school's own.
   *
   * Numbered from the campus's credit note series for the financial year the
   * refund is in, by the same gapless allocator as the invoice. A school
   * that has not set one up gets one opened for it - with last year's prefix
   * and width when there was one, CN otherwise - because refusing would turn
   * money already returned into a refund that cannot be recorded. Its
   * amounts, rate and the invoice it is against are copied from the order by
   * 0110's trigger, not here.
   */
  private async creditNoteWithin(
    client: PoolClient,
    audit: AuditRecorder,
    order: OrderRow,
    reason: string,
  ): Promise<string> {
    const series = await creditNoteSeries(client, order.branch_id, 'CN');
    const next = await nextDocumentNumber(client, series);

    const { rows } = await client.query<{ id: string; total_paise: string; tax_paise: string }>(
      `INSERT INTO course_credit_note
         (tenant_id, branch_id, order_id, series_id, serial, number, reason,
          against_invoice_number, against_invoiced_on, hsn_sac, gst_rate_bp,
          price_paise, tax_paise, total_paise)
       -- The particulars are the order's: 0110's trigger copies them over
       -- these placeholders.
       VALUES ($1, $2, $3, $4, $5, $6, $7, '', now()::date, '', 0, 1, 0, 1)
       RETURNING id, total_paise, tax_paise`,
      [
        order.tenant_id,
        order.branch_id,
        order.id,
        series,
        next.serial,
        next.number,
        (reason.trim().length >= 3 ? reason.trim() : 'Refunded').slice(0, 200),
      ],
    );
    const note = rows[0];

    audit({
      action: 'course_credit_note.issued',
      entityType: 'course_order',
      entityId: order.id,
      branchId: order.branch_id,
      reason,
      summary:
        `Credit note ${next.number} for ${rupees(Number(note?.total_paise ?? order.total_paise))} ` +
        `against tax invoice ${order.invoice_number}`,
      after: {
        creditNoteId: note?.id,
        creditNoteNumber: next.number,
        againstInvoiceNumber: order.invoice_number,
        taxPaise: Number(note?.tax_paise ?? order.tax_paise),
        totalPaise: Number(note?.total_paise ?? order.total_paise),
      },
    });
    return next.number;
  }

  /**
   * The next number in the right series, gaplessly, from 0016's allocator.
   *
   * The series is the branch's, for the supply this sale is - exempt or
   * taxable - in the financial year the money arrived in. The order was only
   * opened once a series existed for the year it was opened in; the year can
   * turn between the order and the capture (31 March, 23:59), and then the
   * new year's series is opened by copying the last one's prefix and width,
   * because refusing would lose a capture over a counter.
   */
  private async allocateInvoiceNumber(
    client: PoolClient,
    order: OrderRow,
  ): Promise<{ seriesId: string; serial: number; number: string }> {
    // An unregistered creator's sale is a bill of supply on their own series
    // (0161, ADR-0020); 0161's trigger refuses any other series for it.
    const supply = order.supplier_unregistered
      ? 'bill_of_supply'
      : order.gst_rate_bp > 0
        ? 'taxable'
        : 'exempt';

    const find = () =>
      client.query<{ id: string }>(
        `SELECT id FROM invoice_series
          WHERE branch_id = $1 AND supply = $2 AND financial_year = app_financial_year(now())`,
        [order.branch_id, supply],
      );

    let series = (await find()).rows[0]?.id;
    if (!series) {
      await client.query(
        `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix, width)
         SELECT tenant_id, branch_id, supply, app_financial_year(now()), prefix, width
           FROM invoice_series
          WHERE branch_id = $1 AND supply = $2
          ORDER BY financial_year DESC
          LIMIT 1
         ON CONFLICT (tenant_id, branch_id, supply, financial_year) DO NOTHING`,
        [order.branch_id, supply],
      );
      series = (await find()).rows[0]?.id;
    }
    if (!series) {
      // Unreachable while orders are refused without a series, and loud if
      // it is reached: the capture rolls back and the aggregator retries,
      // which is better than money recorded with no invoice behind it.
      throw new Error(`No ${supply} invoice series for branch ${order.branch_id}`);
    }

    const { rows } = await client.query<{ serial: number; number: string }>(
      'SELECT serial, number FROM invoice_next_number($1)',
      [series],
    );
    const next = rows[0];
    if (!next) throw new Error(`Invoice series ${series} returned no number`);
    return { seriesId: series, serial: next.serial, number: next.number };
  }

  /**
   * One live entitlement per seat, skipping anybody who already holds one.
   *
   * ON CONFLICT against the partial unique indexes rather than a check first,
   * so that two captures racing for the same child cannot both grant.
   */
  private async grant(
    client: PoolClient,
    order: OrderRow,
  ): Promise<{ granted: number; alreadyHeld: number }> {
    /*
     * A network sale's seat is the buyer's number (S3-API-16, ADR-0014): not
     * a user here and not a pupil, so it seats nobody in a course discussion
     * (0052) - open learners do not join them (owner decision C9).
     */
    if (order.kind === 'network') {
      const { rowCount } = await client.query(
        `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id, network_buyer_ref)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, course_id, network_buyer_ref)
           WHERE status = 'active' AND network_buyer_ref IS NOT NULL
         DO NOTHING`,
        [order.tenant_id, order.branch_id, order.course_id, order.id, order.network_buyer_ref],
      );
      const granted = rowCount ?? 0;
      return { granted, alreadyHeld: 1 - granted };
    }

    if (order.kind === 'self') {
      const { rowCount } = await client.query(
        `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id, holder_user_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, course_id, holder_user_id)
           WHERE status = 'active' AND holder_user_id IS NOT NULL
         DO NOTHING`,
        [order.tenant_id, order.branch_id, order.course_id, order.id, order.buyer_user_id],
      );
      const granted = rowCount ?? 0;
      return { granted, alreadyHeld: 1 - granted };
    }

    const students = order.kind === 'student' ? [order.for_student_id] : order.student_ids;
    const { rowCount } = await client.query(
      `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id, student_id)
       SELECT $1, $2, $3, $4, s.id
         FROM student s
        WHERE s.id = ANY($5::uuid[])
       ON CONFLICT (tenant_id, course_id, student_id)
         WHERE status = 'active' AND student_id IS NOT NULL
       DO NOTHING`,
      [order.tenant_id, order.branch_id, order.course_id, order.id, students],
    );
    const granted = rowCount ?? 0;
    return { granted, alreadyHeld: order.seats - granted };
  }
}

const ORDER_COLUMNS = `id, tenant_id, branch_id, course_id, kind, buyer_user_id, for_student_id,
                       student_ids, seats, price_paise, gst_rate_bp, tax_paise, total_paise,
                       creator_paise, school_paise, split_state, status, invoice_number,
                       network_buyer_ref, commission_paise, commission_tax_paise,
                       commission_account_ref, supplier_unregistered`;

interface OrderRow {
  id: string;
  tenant_id: string;
  branch_id: string;
  course_id: string;
  kind: 'self' | 'student' | 'section' | 'class' | 'network';
  buyer_user_id: string | null;
  network_buyer_ref: string | null;
  for_student_id: string | null;
  student_ids: string[];
  seats: number;
  price_paise: string;
  gst_rate_bp: number;
  tax_paise: string;
  total_paise: string;
  creator_paise: string;
  school_paise: string;
  split_state: string;
  status: string;
  invoice_number: string | null;
  commission_paise: string;
  commission_tax_paise: string;
  commission_account_ref: string | null;
  supplier_unregistered: boolean;
}

/**
 * Whether a refund of this order owes a GST credit note (0110, 0118): it was
 * invoiced, on a tax invoice. A sale's invoice is from the taxable series
 * exactly when it carries a rate (allocateInvoiceNumber), and 0118's trigger
 * checks the series itself.
 */
export function creditNoteDue(order: { invoice_number: string | null; gst_rate_bp: number }): boolean {
  return order.invoice_number !== null && order.gst_rate_bp > 0;
}

/**
 * A campus's credit note series for the financial year, opened when it has
 * none - with last year's prefix and width when there was one, the given
 * prefix otherwise - because refusing would turn money already returned into
 * a refund that cannot be recorded. In the caller's tenant: the seller's for
 * its own notes, the platform's for its commission notes (S2-PAY-15).
 */
export async function creditNoteSeries(client: PoolClient, branchId: string, prefix: string): Promise<string> {
  const find = () =>
    client.query<{ id: string }>(
      `SELECT id FROM invoice_series
        WHERE branch_id = $1 AND supply = 'credit_note' AND financial_year = app_financial_year(now())`,
      [branchId],
    );
  let series = (await find()).rows[0]?.id;
  if (!series) {
    await client.query(
      `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix, width)
       SELECT app_current_tenant_id(), $1, 'credit_note', app_financial_year(now()),
              coalesce(last.prefix, $2), coalesce(last.width, 5)
         FROM (SELECT 1) one
         LEFT JOIN LATERAL (
           SELECT prefix, width FROM invoice_series
            WHERE branch_id = $1 AND supply = 'credit_note'
            ORDER BY financial_year DESC LIMIT 1
         ) last ON true
       ON CONFLICT (tenant_id, branch_id, supply, financial_year) DO NOTHING`,
      [branchId, prefix],
    );
    series = (await find()).rows[0]?.id;
  }
  if (!series) throw new Error(`No credit note series for branch ${branchId}`);
  return series;
}

/** The next number in a series, from 0016's gapless allocator. */
export async function nextDocumentNumber(
  client: PoolClient,
  series: string,
): Promise<{ serial: number; number: string }> {
  const { rows } = await client.query<{ serial: number; number: string }>(
    'SELECT serial, number FROM invoice_next_number($1)',
    [series],
  );
  if (!rows[0]) throw new Error(`Series ${series} returned no number`);
  return rows[0];
}
/** A network sale's commission, for the trail; nothing for any other sale. */
function commissionFacts(order: OrderRow): Record<string, unknown> {
  const leg = Number(order.commission_paise) + Number(order.commission_tax_paise);
  if (leg === 0) return {};
  return {
    commissionPaise: Number(order.commission_paise),
    commissionTaxPaise: Number(order.commission_tax_paise),
    commissionTo: order.commission_account_ref,
  };
}