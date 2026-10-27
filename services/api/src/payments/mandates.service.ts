import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import type { AuditRecorder } from '../database/audit';
import { FEES_READ, rupees } from '../finance/finance.service';
import { SmsService } from '../sms/sms.service';
import { collectingDestination } from './linked-account';
import { owedOn } from './owed';
import { Razorpay, RazorpayError, RazorpayUnavailableError, aggregatorError } from './razorpay';
import type { RazorpayOrder, RazorpayPayment } from './razorpay';
import type {
  ChargeResult,
  Debit,
  DebitQuery,
  Mandate,
  MandateRegistration,
  NoticeResult,
  RegisterMandate,
  ScheduleDebit,
} from './mandates.dto';

const PROVIDER = 'razorpay';

/**
 * A registration charge, not a fee.
 *
 * Banks want a real transaction to prove the account works, and a rupee
 * is the convention. It is refunded; the mandate is the point.
 */
const REGISTRATION_PAISE = 100;

/** The template a school registers with its DLT operator for this. */
const NOTICE_TEMPLATE = 'autopay_notice';

/**
 * UPI AutoPay, in three acts that cannot be collapsed into one.
 *
 * **Register.** A guardian authorises a ceiling, a frequency and an end
 * date once. Nothing is collected; a rupee is charged to prove the
 * account works and the authorisation is what we keep.
 *
 * **Notify.** Every debit must be preceded by a notice to the payer.
 * Not accompanied by one - ahead of it. So this is its own operation
 * and its own pass over the queue.
 *
 * **Charge.** Only debits whose notice has been out long enough, and
 * only for amounts inside the mandate's cap.
 *
 * The temptation is a single `collectFees()` that does all three, and
 * it would be wrong in a way that is invisible until a regulator asks:
 * the notice would go out in the same second as the debit, which is
 * not a notice period. The three-step shape is the rule, expressed.
 */
@Injectable()
export class MandatesService {
  private readonly logger = new Logger(MandatesService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly razorpay: Razorpay,
    private readonly sms: SmsService,
    private readonly scope: ScopeService,
  ) {}

  // ------------------------------------------------------------- register

  async register(body: RegisterMandate): Promise<MandateRegistration> {
    const student = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ branch_id: string; full_name: string }>(
        'SELECT branch_id, full_name FROM student WHERE id = $1',
        [body.studentId],
      );
      return rows[0];
    });
    if (!student) throw new NotFoundException('No such student.');

    const endsOn = body.endsOn ?? null;

    /*
     * Three steps, and the aggregator is asked in the middle one with no
     * transaction open (S2-PAY-06): a registration that waited on a slow
     * aggregator inside a transaction held a pooled connection for as long
     * as the aggregator took.
     *
     * The mandate row first, pending, so there is a record before anything
     * exists there. Then the customer and the registration order. Then both
     * are written down, with the registration rupee's payment row - the
     * handle the capture webhook finds the mandate by.
     */
    const opened = await this.db.mutate(async (client, audit) => {
      // A school that cannot collect has nothing to collect a mandate for,
      // and the registration rupee is itself collected (ADR-0007).
      const destination = await collectingDestination(client);

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO payment_mandate
           (tenant_id, branch_id, student_id, payer_label, payer_phone, provider,
            max_amount_paise, frequency, starts_on, ends_on, status)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, current_date, $8, 'pending')
         RETURNING id`,
        [
          student.branch_id,
          body.studentId,
          body.payerName,
          body.payerPhone,
          PROVIDER,
          body.maxAmountPaise,
          body.frequency ?? 'monthly',
          endsOn,
        ],
      );
      const created = rows[0];
      if (!created) throw new ConflictException('The mandate could not be created.');

      audit({
        action: 'mandate.registration_opened',
        entityType: 'payment_mandate',
        entityId: created.id,
        branchId: student.branch_id,
        summary: `AutoPay up to ${rupees(body.maxAmountPaise)} for ${student.full_name}, asking the aggregator`,
        after: { cap: body.maxAmountPaise, transferTo: destination.linkedAccount },
      });
      return { mandateId: created.id, destination };
    });
    const { mandateId, destination } = opened;

    let customer: { id: string };
    let order: RazorpayOrder;
    try {
      customer = await this.razorpay.createCustomer({
        name: body.payerName,
        contact: body.payerPhone,
        notes: { studentId: body.studentId },
      });

      /*
       * Seconds, as Razorpay counts. `expire_at` is the authorisation's
       * own end - the bank stops honouring it then, whatever we think -
       * so where a school gave no end date this is deliberately far out
       * rather than absent: a mandate the bank expires silently is the
       * failure that shows up as unexplained missed collections.
       */
      const startAt = Math.floor(Date.now() / 1000);
      const expireBy = endsOn
        ? Math.floor(new Date(`${endsOn}T23:59:59Z`).getTime() / 1000)
        : startAt + 10 * 365 * 24 * 60 * 60;

      order = await this.razorpay.createMandateOrder({
        customerId: customer.id,
        amountPaise: REGISTRATION_PAISE,
        receipt: `mandate/${mandateId.slice(0, 8)}`,
        destination,
        maxAmountPaise: body.maxAmountPaise,
        frequency: body.frequency ?? 'monthly',
        startAt,
        expireBy,
        notes: { mandateId, studentId: body.studentId },
      });
    } catch (error) {
      await this.registrationFailed(mandateId, student.branch_id, error);
      throw aggregatorError(error, 'registration');
    }

    return this.db.mutate(async (client, audit) => {
      await client.query(
        `UPDATE payment_mandate
            SET provider_customer_ref = $2, provider_payload = $3
          WHERE id = $1`,
        [mandateId, customer.id, JSON.stringify({ registrationOrder: order })],
      );

      /*
       * The registration rupee, written as an ordinary payment.
       *
       * Two reasons, and the second is the load-bearing one. A rupee
       * really is taken from the family, so it belongs in the table that
       * records money taken from families - and it is refunded, which is
       * also a payment thing. But it is also the only handle the webhook
       * has: an event arrives with no tenant, and `app_resolve_payment`
       * turns an order id into a school. Recording the order here is what
       * lets a mandate be activated by a signed webhook rather than by
       * anybody's say-so, without a second cross-tenant lookup.
       *
       * S2-DAT-09 made `invoice_id` nullable for exactly this: there is
       * no bill behind it.
       */
      await client.query(
        `INSERT INTO payment
           (tenant_id, branch_id, invoice_id, mandate_id, amount_paise, method, status,
            escrow_state, provider, provider_ref, provider_payload, idempotency_key,
            transfer_account_ref)
         VALUES (app_current_tenant_id(), $1, NULL, $2, $3, 'upi', 'pending', 'held',
                 $4, $5, $6, $7, $8)`,
        [
          student.branch_id,
          mandateId,
          REGISTRATION_PAISE,
          PROVIDER,
          order.id,
          JSON.stringify({ registration: true, order }),
          `mandate-registration:${mandateId}`,
          destination.linkedAccount,
        ],
      );

      audit({
        action: 'mandate.registration_started',
        entityType: 'payment_mandate',
        entityId: mandateId,
        branchId: student.branch_id,
        summary: `AutoPay up to ${rupees(body.maxAmountPaise)} for ${student.full_name}`,
        after: {
          orderId: order.id,
          customerId: customer.id,
          cap: body.maxAmountPaise,
          transferTo: destination.linkedAccount,
        },
      });

      return {
        mandateId,
        orderId: order.id,
        customerId: customer.id,
        amountPaise: REGISTRATION_PAISE,
        keyId: this.razorpay.config()?.keyId ?? '',
      };
    });
  }

  /**
   * The aggregator gave no registration order, so the mandate never began.
   * Closed as failed, with the reason, so the list does not show a pending
   * registration nobody can complete. Registering again is a new mandate.
   * Best effort: a pending mandate with no order is inert - nothing can
   * activate it without a signed capture of an order it does not have.
   */
  private async registrationFailed(
    mandateId: string,
    branchId: string,
    error: unknown,
  ): Promise<void> {
    const timedOut = error instanceof RazorpayUnavailableError && error.timedOut;
    const reason =
      error instanceof RazorpayUnavailableError || error instanceof RazorpayError
        ? error.detail
        : (error as Error).message;
    const why = timedOut
      ? 'The payment aggregator did not answer in time, so the registration was not opened.'
      : `The payment aggregator gave no registration order: ${reason}`;
    try {
      await this.db.mutate(async (client, audit) => {
        await client.query(
          `UPDATE payment_mandate SET status = 'failed', ended_reason = $2
            WHERE id = $1 AND status = 'pending'`,
          [mandateId, why.slice(0, 500)],
        );
        audit({
          action: 'mandate.registration_failed',
          entityType: 'payment_mandate',
          entityId: mandateId,
          branchId,
          summary: why.slice(0, 200),
          after: { reason, timedOut },
        });
      });
    } catch (recordError) {
      this.logger.error(
        `Mandate ${mandateId}: ${why}, and that could not be recorded: ${(recordError as Error).message}`,
      );
    }
  }

  /**
   * The token arrived, so the mandate is live.
   *
   * Takes the caller's client rather than opening its own transaction,
   * because the caller is the webhook that is recording the registration
   * rupee as captured. The rupee proving the account works and the
   * authorisation it proves are one fact, and committing one without the
   * other leaves either a mandate nobody paid for or a payment that
   * bought nothing.
   *
   * Until this runs the mandate is pending and cannot be charged - the
   * table's own constraint says an active mandate holds a token, so
   * there is no state in which a collection run picks up a half-finished
   * registration.
   */
  async activateWithin(
    client: PoolClient,
    audit: AuditRecorder,
    mandateId: string,
    tokenId: string,
  ): Promise<boolean> {
    const { rowCount } = await client.query(
      `UPDATE payment_mandate
          SET status = 'active', provider_token_ref = $2
        WHERE id = $1 AND status = 'pending'`,
      [mandateId, tokenId],
    );

    audit({
      action: rowCount ? 'mandate.activated' : 'mandate.activation_ignored',
      entityType: 'payment_mandate',
      entityId: mandateId,
      summary: rowCount
        ? 'The authorisation was confirmed.'
        : 'A confirmation arrived for a mandate that was not pending.',
      after: { tokenId },
    });

    return Boolean(rowCount);
  }

  /**
   * The standing authorisations, as far as this person reaches.
   *
   * A named student has already been checked by the guard; the filter is
   * what keeps the list without one from being every family's bank
   * authorisation in the school. studentFilter numbers its own placeholders
   * from $1, so its parameters go first.
   */
  async list(tenantId: string, userId: string, studentId?: string): Promise<Mandate[]> {
    // Through the grants that carry the route's cell (S3-API-43).
    const scope = await this.scope.studentScope(tenantId, userId, FEES_READ);
    const filter = this.scope.studentFilter(scope, userId, 's');
    const params: unknown[] = [...filter.params];
    let where = `WHERE EXISTS (
         SELECT 1 FROM student s WHERE s.id = payment_mandate.student_id AND ${filter.sql}
       )`;
    if (studentId) {
      params.push(studentId);
      where += ` AND student_id = $${params.length}`;
    }
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<MandateRow>(
        `SELECT ${MANDATE_COLUMNS} FROM payment_mandate ${where} ORDER BY created_at DESC`,
        params,
      );
      return rows.map(toMandate);
    });
  }

  /**
   * One mandate by id, for this service's own reads around a write.
   *
   * Not narrowed by reach here: the guard has already checked the mandate's
   * student on the routes that call this (S2-API-18), before anything ran.
   */
  private async find(id: string): Promise<Mandate | undefined> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<MandateRow>(
        `SELECT ${MANDATE_COLUMNS} FROM payment_mandate WHERE id = $1`,
        [id],
      );
      const row = rows[0];
      return row ? toMandate(row) : undefined;
    });
  }

  async revoke(id: string, reason: string): Promise<Mandate> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ status: string }>(
        'SELECT status FROM payment_mandate WHERE id = $1 FOR UPDATE',
        [id],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such mandate.');
      if (row.status === 'revoked') {
        throw new ConflictException('That mandate is already revoked.');
      }

      await client.query(
        `UPDATE payment_mandate SET status = 'revoked', ended_reason = $2 WHERE id = $1`,
        [id, reason],
      );

      /*
       * Scheduled debits go with it.
       *
       * A revoked authorisation with debits still queued against it is
       * the arrangement that takes money a family has withdrawn
       * permission for. Cancelled rather than deleted, so the record
       * says what was going to happen and did not.
       */
      await client.query(
        `UPDATE mandate_debit SET status = 'cancelled'
          WHERE mandate_id = $1 AND status IN ('scheduled', 'notified')`,
        [id],
      );

      audit({
        action: 'mandate.revoked',
        entityType: 'payment_mandate',
        entityId: id,
        reason,
        before: { status: row.status },
        after: { status: 'revoked' },
      });
    });

    const found = await this.find(id);
    if (!found) throw new NotFoundException('No such mandate.');
    return found;
  }

  // --------------------------------------------------------------- notify

  /**
   * Schedules an intended debit. Nothing is collected here.
   *
   * The cap is checked now as well as by the bank later, because
   * finding out at the bank means the notice has already gone to the
   * parent for an amount that was never going to be taken.
   */
  async schedule(body: ScheduleDebit): Promise<Debit> {
    const mandate = await this.find(body.mandateId);
    if (!mandate) throw new NotFoundException('No such mandate.');
    if (mandate.status !== 'active') {
      throw new UnprocessableEntityException(
        `That mandate is ${mandate.status}, so nothing can be collected under it.`,
      );
    }
    if (body.amountPaise > mandate.maxAmountPaise) {
      throw new UnprocessableEntityException(
        `${rupees(body.amountPaise)} is more than the ${mandate.maxAmount} this family ` +
          'authorised. The bank would refuse it, so a new mandate is needed.',
      );
    }
    if (mandate.endsOn && body.dueOn > mandate.endsOn) {
      throw new UnprocessableEntityException(
        `That mandate lapses on ${mandate.endsOn}, before ${body.dueOn}.`,
      );
    }
    if (body.invoiceId) await this.billOfTheMandatesChild(body.invoiceId, mandate);

    const id = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO mandate_debit
           (tenant_id, mandate_id, invoice_id, amount_paise, due_on, status, idempotency_key)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, 'scheduled', $5)
         ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
         RETURNING id`,
        [body.mandateId, body.invoiceId ?? null, body.amountPaise, body.dueOn, body.idempotencyKey],
      );

      const created = rows[0]?.id;
      if (created) {
        audit({
          action: 'mandate.debit_scheduled',
          entityType: 'mandate_debit',
          entityId: created,
          summary: `${rupees(body.amountPaise)} due ${body.dueOn}`,
          after: { mandateId: body.mandateId, amountPaise: body.amountPaise },
        });
        return created;
      }

      // Already scheduled by an earlier run. The honest answer is the
      // debit they already have rather than a second one.
      const { rows: existing } = await client.query<{ id: string }>(
        'SELECT id FROM mandate_debit WHERE idempotency_key = $1',
        [body.idempotencyKey],
      );
      const found = existing[0]?.id;
      if (!found) throw new ConflictException('That debit could not be scheduled.');
      audit({
        action: 'mandate.debit_already_scheduled',
        entityType: 'mandate_debit',
        entityId: found,
        summary: 'A collection run repeated and took nothing twice.',
      });
      return found;
    });

    return this.debit(id);
  }

  /**
   * The bill a debit is for must be the mandate's own child's (S2-PAY-11).
   *
   * A mandate is one family's authorisation for one child. A debit under it
   * against another child's bill would take this family's money to pay
   * somebody else's - and credit that bill when it arrived. The guard has
   * already checked the caller reaches both; this checks they are the same
   * child. One answer for another child's bill, another school's and an id
   * that names none, so the route cannot be used to ask which bills exist.
   */
  private async billOfTheMandatesChild(invoiceId: string, mandate: Mandate): Promise<void> {
    const ours = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ ok: boolean }>(
        'SELECT true AS ok FROM invoice WHERE id = $1 AND student_id = $2',
        [invoiceId, mandate.studentId],
      );
      return rows.length > 0;
    });
    if (!ours) {
      throw new UnprocessableEntityException(
        'That bill is not one of this child’s, so it cannot be collected under this mandate.',
      );
    }
  }

  /**
   * Sends the pre-debit notice for everything due.
   *
   * A debit only moves to 'notified' if the message actually went. A
   * failed notice leaves it scheduled, which means the charge pass will
   * not pick it up - that is the safe direction: a parent not told is a
   * debit not taken, rather than a debit taken silently.
   */
  async notifyDue(dueBy: string): Promise<NoticeResult> {
    const due = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        id: string;
        amount_paise: string;
        due_on: string;
        payer_phone: string | null;
        payer_label: string | null;
      }>(
        `SELECT d.id, d.amount_paise, d.due_on::text, m.payer_phone, m.payer_label
           FROM mandate_debit d
           JOIN payment_mandate m ON m.id = d.mandate_id
          WHERE d.status = 'scheduled'
            AND d.due_on <= $1
            AND m.status = 'active'
          ORDER BY d.due_on`,
        [dueBy],
      );
      return rows;
    });

    const result: NoticeResult = { notified: 0, failed: 0, needsAttention: [] };

    for (const row of due) {
      if (!row.payer_phone) {
        result.failed += 1;
        result.needsAttention.push(row.id);
        continue;
      }

      try {
        const message = await this.sms.send({
          template: NOTICE_TEMPLATE,
          to: row.payer_phone,
          values: {
            guardian: row.payer_label ?? 'Parent',
            amount: rupees(Number(row.amount_paise)).replace('₹', 'Rs '),
            dueDate: row.due_on,
          },
          // One notice per debit, whatever re-runs.
          idempotencyKey: `autopay-notice:${row.id}`,
        });

        if (message.status === 'failed') {
          result.failed += 1;
          result.needsAttention.push(row.id);
          continue;
        }

        await this.markNotified(row.id, message.id);
        result.notified += 1;
      } catch (error) {
        // A school with no approved template cannot notify, and
        // therefore must not debit. Recorded, not worked around.
        this.logger.warn(`Notice for debit ${row.id}: ${(error as Error).message}`);
        result.failed += 1;
        result.needsAttention.push(row.id);
      }
    }

    return result;
  }

  private async markNotified(debitId: string, messageId: string): Promise<void> {
    await this.db.mutate(async (client, audit) => {
      await client.query(
        `UPDATE mandate_debit
            SET status = 'notified', notified_at = now(), notice_message_id = $2
          WHERE id = $1 AND status = 'scheduled'`,
        [debitId, messageId],
      );
      audit({
        action: 'mandate.debit_notified',
        entityType: 'mandate_debit',
        entityId: debitId,
        after: { noticeMessageId: messageId },
      });
    });
  }

  // --------------------------------------------------------------- charge

  /**
   * Charges the debits whose notice has been out long enough.
   *
   * `noticeHours` has a floor rather than a default that can be argued
   * down: the API refuses anything under twenty-four, so a deployment
   * can be stricter and never quicker. A collection run that could pass
   * `0` would be a collection run that skips the rule.
   */
  async chargeNotified(noticeHours: number): Promise<ChargeResult> {
    const hours = Math.max(24, noticeHours);

    const ready = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        id: string;
        mandate_id: string;
        invoice_id: string | null;
        amount_paise: string;
        branch_id: string;
        customer_ref: string | null;
        token_ref: string | null;
        max_amount_paise: string;
        mandate_status: string;
        waited: boolean;
      }>(
        `SELECT d.id, d.mandate_id, d.invoice_id, d.amount_paise,
                m.branch_id, m.provider_customer_ref AS customer_ref,
                m.provider_token_ref AS token_ref, m.max_amount_paise,
                m.status AS mandate_status,
                (d.notified_at <= now() - ($1 || ' hours')::interval) AS waited
           FROM mandate_debit d
           JOIN payment_mandate m ON m.id = d.mandate_id
          WHERE d.status = 'notified'
          ORDER BY d.due_on`,
        [String(hours)],
      );
      return rows;
    });

    const result: ChargeResult = { charged: 0, failed: 0, waiting: 0, needsAttention: [] };

    for (const row of ready) {
      if (!row.waited) {
        result.waiting += 1;
        continue;
      }
      if (row.mandate_status !== 'active' || !row.token_ref || !row.customer_ref) {
        // Revoked between the notice and the charge, which is exactly
        // the window a family uses when they change their mind.
        await this.failDebit(row.id, 'The mandate is no longer active.');
        result.failed += 1;
        result.needsAttention.push(row.id);
        continue;
      }
      if (Number(row.amount_paise) > Number(row.max_amount_paise)) {
        await this.failDebit(row.id, 'More than the family authorised.');
        result.failed += 1;
        result.needsAttention.push(row.id);
        continue;
      }

      try {
        await this.charge(row);
        result.charged += 1;
      } catch (error) {
        const why = (error as Error).message;
        this.logger.warn(`Debit ${row.id}: ${why}`);
        await this.failDebit(row.id, why);
        result.failed += 1;
        result.needsAttention.push(row.id);
      }
    }

    return result;
  }

  /**
   * One debit: a pending payment row, an order, a recurring charge, and the
   * outcome written onto the row.
   *
   * The row comes first (S2-PAY-07). It used to be written after the charge,
   * so anything that failed between the bank taking the money and the row
   * being written - this process dying, the database refusing - left a real
   * charge with no record here: no row for the capture webhook to find, and
   * nothing for reconciliation to ask about. Now the row and its order exist
   * before the charge is asked for, so a charge that happened is always one
   * the webhook and reconciliation can find.
   *
   * And it is idempotent on the debit: the row's key is the debit's own id,
   * so a run interrupted half-way and run again finds the row it left and
   * asks the aggregator what became of its order before charging anything a
   * second time.
   */
  private async charge(row: {
    id: string;
    mandate_id: string;
    invoice_id: string | null;
    amount_paise: string;
    branch_id: string;
    customer_ref: string | null;
    token_ref: string | null;
  }): Promise<void> {
    const amount = Number(row.amount_paise);
    const key = `autopay:${row.id}`;

    /*
     * The row, in a short transaction of its own, with the bill locked.
     *
     * A bill is paid once (S2-PAY-11). A debit against a bill that has since
     * been paid - by hand, at the counter, or by a checkout still open - is
     * not taken: the family is not charged for a bill that no longer owes
     * it. Thrown, so the run fails the debit with the reason, as it does
     * one the bank refused. Asked and written under one lock, so the
     * pending row itself now holds the bill against a checkout opened in
     * the moments the charge takes.
     *
     * Where this debit's money goes is read per debit rather than once per
     * run: a school whose account is suspended part-way through a run stops
     * collecting at the next debit, not at the next run. A school that
     * cannot collect fails the debit with the reason, which is the safe
     * direction - a debit not taken, not a debit taken into the platform.
     */
    const opened = await this.db.mutate(async (client, audit) => {
      const { rows: found } = await client.query<{
        id: string;
        status: string;
        provider_ref: string | null;
        transfer_account_ref: string | null;
      }>(
        `SELECT id, status, provider_ref, transfer_account_ref
           FROM payment WHERE idempotency_key = $1 FOR UPDATE`,
        [key],
      );
      const earlier = found[0];
      if (earlier) {
        audit({
          action: 'mandate.debit_resumed',
          entityType: 'mandate_debit',
          entityId: row.id,
          branchId: row.branch_id,
          summary: 'A charge run met this debit’s payment from an earlier run.',
          after: { paymentId: earlier.id, status: earlier.status, orderId: earlier.provider_ref },
        });
        return {
          paymentId: earlier.id,
          status: earlier.status,
          orderId: earlier.provider_ref,
          destination: earlier.transfer_account_ref
            ? { linkedAccount: earlier.transfer_account_ref }
            : await collectingDestination(client),
        };
      }

      if (row.invoice_id) {
        const owed = await owedOn(client, row.invoice_id);
        const available = !owed || owed.status === 'void' ? 0 : owed.availablePaise;
        if (amount > available) {
          throw new UnprocessableEntityException(
            `${rupees(amount)} is more than the ${rupees(available)} left to pay on that bill, so ` +
              'it was not taken.',
          );
        }
      }
      const destination = await collectingDestination(client);

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO payment
           (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
            provider, idempotency_key, mandate_id, transfer_account_ref)
         VALUES (app_current_tenant_id(), $1, $2, $3, 'upi', 'pending', 'held', $4, $5, $6, $7)
         RETURNING id`,
        [
          row.branch_id,
          row.invoice_id,
          amount,
          PROVIDER,
          key,
          row.mandate_id,
          destination.linkedAccount,
        ],
      );
      const payment = rows[0];
      if (!payment) throw new ConflictException('The payment could not be recorded.');
      audit({
        action: 'mandate.debit_opened',
        entityType: 'mandate_debit',
        entityId: row.id,
        branchId: row.branch_id,
        summary: `${rupees(amount)} about to be taken under a standing authorisation`,
        after: { paymentId: payment.id, transferTo: destination.linkedAccount },
      });
      return { paymentId: payment.id, status: 'pending', orderId: null, destination };
    });

    const { paymentId, destination } = opened;
    if (opened.status !== 'pending') {
      // Already decided by an earlier run, or by the aggregator's own notice.
      if (opened.status === 'failed') throw new Error('An earlier attempt at this debit failed.');
      await this.markCharged(row, paymentId, opened.orderId, null);
      return;
    }

    let orderId = opened.orderId;
    if (orderId) {
      /*
       * An earlier run got as far as the order and stopped. Whether it also
       * charged is the aggregator's to say: any attempt against the order
       * means a charge was asked for, and the webhook and reconciliation
       * settle it. Charging again would be charging twice.
       */
      const attempts = await this.razorpay.paymentsForOrder(orderId);
      if (attempts.length > 0) {
        await this.markCharged(row, paymentId, orderId, null);
        return;
      }
    } else {
      let order: RazorpayOrder;
      try {
        order = await this.razorpay.createOrder({
          amountPaise: amount,
          receipt: `autopay/${row.id.slice(0, 8)}`,
          destination,
          notes: { debitId: row.id, mandateId: row.mandate_id },
        });
      } catch (error) {
        // No order, so nothing anybody could have charged.
        await this.closePayment(paymentId, 'No order was opened for the debit.');
        throw error;
      }
      orderId = order.id;
      await this.db.mutate(async (client, audit) => {
        await client.query(
          `UPDATE payment SET provider_ref = $2, provider_payload = $3
            WHERE id = $1 AND provider_ref IS NULL`,
          [paymentId, order.id, JSON.stringify({ order })],
        );
        audit({
          action: 'payment.started',
          entityType: 'payment',
          entityId: paymentId,
          branchId: row.branch_id,
          summary: `${rupees(amount)} under a standing authorisation`,
          after: { orderId: order.id, debitId: row.id, transferTo: destination.linkedAccount },
        });
      });
    }

    let charged: RazorpayPayment;
    try {
      charged = await this.razorpay.chargeToken({
        customerId: row.customer_ref ?? '',
        tokenId: row.token_ref ?? '',
        orderId,
        amountPaise: amount,
        description: 'School fees',
      });
    } catch (error) {
      if (error instanceof RazorpayError) {
        // Refused: the bank or the aggregator said no, so nothing was taken.
        await this.closePayment(paymentId, error.detail);
        throw error;
      }
      /*
       * No answer. The charge may have gone through, so the debit is not
       * failed and is not tried again: it is charged, its payment pending,
       * and the capture webhook or the reconcile pass - both of which can
       * find this row by its order - say whether the money moved.
       */
      this.logger.warn(`Debit ${row.id}: the charge was not answered; left to the aggregator.`);
      await this.markCharged(row, paymentId, orderId, null);
      return;
    }

    await this.markCharged(row, paymentId, orderId, charged);
  }

  /**
   * The debit is charged and its payment holds what the aggregator said.
   *
   * Left pending unless Razorpay already says captured: the webhook is still
   * the authority on whether money arrived, exactly as it is for a payment a
   * parent makes by hand. This does not shortcut that. And a capture is
   * credited only if the bill still owes it, asked again under its lock: a
   * bill paid meanwhile is not credited twice, and the capture webhook -
   * which returns a payment beyond what its bill owes - decides it.
   */
  private async markCharged(
    row: { id: string; branch_id: string; invoice_id: string | null; amount_paise: string },
    paymentId: string,
    orderId: string | null,
    charged: RazorpayPayment | null,
  ): Promise<void> {
    const amount = Number(row.amount_paise);
    await this.db.mutate(async (client, audit) => {
      let succeeded = charged?.status === 'captured';
      if (succeeded && row.invoice_id) {
        const owed = await owedOn(client, row.invoice_id, { excluding: paymentId });
        if (!owed || owed.status === 'void' || amount > owed.outstandingPaise) succeeded = false;
      }
      if (charged) {
        await client.query(
          `UPDATE payment
              SET status = CASE WHEN $2 AND status = 'pending' THEN 'succeeded' ELSE status END,
                  paid_at = CASE WHEN $2 AND status = 'pending' THEN now() ELSE paid_at END,
                  provider_payload = coalesce(provider_payload, '{}'::jsonb) || $3::jsonb
            WHERE id = $1`,
          [paymentId, succeeded, JSON.stringify({ recurring: charged })],
        );
      }

      const { rowCount } = await client.query(
        `UPDATE mandate_debit SET status = 'charged', payment_id = $2
          WHERE id = $1 AND status = 'notified'`,
        [row.id, paymentId],
      );

      audit({
        action: rowCount ? 'mandate.debit_charged' : 'mandate.debit_charge_replayed',
        entityType: 'mandate_debit',
        entityId: row.id,
        branchId: row.branch_id,
        summary: charged
          ? `${rupees(amount)} taken under a standing authorisation`
          : `${rupees(amount)} asked for under a standing authorisation; the aggregator will say ` +
            'whether it was taken',
        after: { paymentId, orderId, razorpayId: charged?.id ?? null },
      });
    });
  }

  /**
   * The debit's payment, closed as failed: no charge was made against it.
   * Best effort - if it cannot be written, the row is a pending one the
   * reconcile pass meets, and it charged nobody.
   */
  private async closePayment(paymentId: string, why: string): Promise<void> {
    try {
      await this.db.mutate(async (client, audit) => {
        await client.query(
          `UPDATE payment
              SET status = 'failed',
                  provider_payload = coalesce(provider_payload, '{}'::jsonb) || $2::jsonb
            WHERE id = $1 AND status = 'pending'`,
          [paymentId, JSON.stringify({ debitFailed: why.slice(0, 500) })],
        );
        audit({
          action: 'payment.failed',
          entityType: 'payment',
          entityId: paymentId,
          summary: why.slice(0, 200) || 'The debit did not go through.',
        });
      });
    } catch (error) {
      this.logger.error(`Payment ${paymentId}: could not be closed: ${(error as Error).message}`);
    }
  }

  private async failDebit(debitId: string, why: string): Promise<void> {
    await this.db.mutate(async (client, audit) => {
      await client.query(`UPDATE mandate_debit SET status = 'failed', failure = $2 WHERE id = $1`, [
        debitId,
        why.slice(0, 500) || 'No reason given.',
      ]);
      audit({
        action: 'mandate.debit_failed',
        entityType: 'mandate_debit',
        entityId: debitId,
        summary: why.slice(0, 200),
      });
    });
  }

  // ----------------------------------------------------------------- read

  async debit(id: string): Promise<Debit> {
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<DebitRow>(
        `SELECT ${DEBIT_COLUMNS} FROM mandate_debit WHERE id = $1`,
        [id],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such debit.');
    return toDebit(row);
  }

  /**
   * The debits, as far as this person reaches.
   *
   * A named mandate has already been checked by the guard; the filter keeps
   * the list without one to the children this person reaches, as the
   * mandates list does. studentFilter numbers its own placeholders from $1,
   * so its parameters go first.
   */
  async debits(tenantId: string, userId: string, query: DebitQuery): Promise<Debit[]> {
    // Through the grants that carry the route's cell (S3-API-43).
    const scope = await this.scope.studentScope(tenantId, userId, FEES_READ);
    const filter = this.scope.studentFilter(scope, userId, 's');
    const params: unknown[] = [...filter.params];
    const clauses: string[] = [
      `EXISTS (
         SELECT 1 FROM payment_mandate m JOIN student s ON s.id = m.student_id
          WHERE m.id = mandate_debit.mandate_id AND ${filter.sql}
       )`,
    ];
    if (query.status) {
      params.push(query.status);
      clauses.push(`status = $${params.length}`);
    }
    if (query.mandateId) {
      params.push(query.mandateId);
      clauses.push(`mandate_id = $${params.length}`);
    }
    if (query.dueBy) {
      params.push(query.dueBy);
      clauses.push(`due_on <= $${params.length}`);
    }
    const where = `WHERE ${clauses.join(' AND ')}`;

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<DebitRow>(
        `SELECT ${DEBIT_COLUMNS} FROM mandate_debit ${where} ORDER BY due_on DESC LIMIT 500`,
        params,
      );
      return rows.map(toDebit);
    });
  }
}

const MANDATE_COLUMNS = `id, student_id, payer_label, payer_phone, max_amount_paise, frequency,
                         starts_on::text, ends_on::text, status, ended_reason, provider_token_ref`;

interface MandateRow {
  id: string;
  student_id: string;
  payer_label: string | null;
  payer_phone: string | null;
  max_amount_paise: string;
  frequency: string;
  starts_on: string;
  ends_on: string | null;
  status: string;
  ended_reason: string | null;
  provider_token_ref: string | null;
}

function toMandate(row: MandateRow): Mandate {
  const cap = Number(row.max_amount_paise);
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: row.id,
    studentId: row.student_id,
    payerLabel: row.payer_label,
    payerPhone: row.payer_phone,
    maxAmountPaise: cap,
    maxAmount: rupees(cap),
    frequency: row.frequency,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    status: row.status,
    endedReason: row.ended_reason,
    // All three, because any one of them missing is a collection run
    // that fails at the last step.
    usable:
      row.status === 'active' &&
      row.provider_token_ref !== null &&
      (row.ends_on === null || row.ends_on >= today),
  };
}

const DEBIT_COLUMNS = `id, mandate_id, invoice_id, amount_paise, due_on::text, status,
                       notified_at, payment_id, failure`;

interface DebitRow {
  id: string;
  mandate_id: string;
  invoice_id: string | null;
  amount_paise: string;
  due_on: string;
  status: string;
  notified_at: Date | null;
  payment_id: string | null;
  failure: string | null;
}

function toDebit(row: DebitRow): Debit {
  const paise = Number(row.amount_paise);
  return {
    id: row.id,
    mandateId: row.mandate_id,
    invoiceId: row.invoice_id,
    amountPaise: paise,
    amount: rupees(paise),
    dueOn: row.due_on,
    status: row.status,
    notifiedAt: row.notified_at?.toISOString() ?? null,
    paymentId: row.payment_id,
    failure: row.failure,
  };
}
