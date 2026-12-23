import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { rupees } from '../finance/finance.service';
import { owedOn } from './owed';
import type { CounterMethod, CounterPayment, RecordCounterPayment } from './counter-payments.dto';

const METHOD_WORDS: Record<CounterMethod, string> = {
  cash: 'cash',
  cheque: 'cheque',
  bank_transfer: 'bank transfer',
};

/** Today in India, 'YYYY-MM-DD'. */
function todayInIndia(now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/**
 * Money taken at the school's counter (S3-API-60): cash, a cheque, or a bank
 * transfer the family brings the UTR for.
 *
 * None of it passes through the aggregator, so none of it is in escrow: the
 * money is already the school's, and the row is written settled on the day it
 * was received. It is still one payment row like an online one, so the bill's
 * totals (the invoice_recompute trigger), its receipt number (the
 * payment_receipt_number trigger, S4-API-136), the pupil's Fees tab and the
 * collection report all treat it alike.
 *
 * A cheque is a receipt "subject to realisation", as the printed receipt says:
 * credited when handed over, and taken back if it bounces (S4-API-140).
 */
@Injectable()
export class CounterPaymentsService {
  constructor(private readonly db: DatabaseService) {}

  async record(invoiceId: string, body: RecordCounterPayment): Promise<CounterPayment> {
    const today = todayInIndia();
    const paidOn = body.paidOn ?? today;
    if (Number.isNaN(Date.parse(`${paidOn}T00:00:00Z`)) || new Date(`${paidOn}T00:00:00Z`).toISOString().slice(0, 10) !== paidOn) {
      throw new UnprocessableEntityException('That date does not exist.');
    }
    if (paidOn > today) {
      throw new UnprocessableEntityException('A payment cannot be recorded for a day that has not come yet.');
    }
    const yearAgo = todayInIndia(new Date(Date.now() - 366 * 86_400_000));
    if (paidOn < yearAgo) {
      throw new UnprocessableEntityException('That is more than a year ago. Money that old is entered by the accounts office as an adjustment, not as a counter payment.');
    }

    const reference =
      body.method === 'cheque'
        ? `Cheque ${body.chequeNo}, ${body.bank?.trim()}`
        : body.method === 'bank_transfer'
          ? body.reference!.toUpperCase()
          : null;
    const key = `counter:${body.idempotencyKey}`;

    return this.db.mutate(async (client, audit) => {
      // The same key again: what was recorded, not a second payment.
      const { rows: earlier } = await client.query<{
        id: string; invoice_id: string; amount_paise: string; method: CounterMethod; receipt_no: string; paid_on: string;
      }>(
        `SELECT id, invoice_id, amount_paise, method, receipt_no,
                (paid_at AT TIME ZONE 'Asia/Kolkata')::date::text AS paid_on
           FROM payment WHERE idempotency_key = $1`,
        [key],
      );
      const before = earlier[0];
      if (before) {
        if (before.invoice_id !== invoiceId || Number(before.amount_paise) !== body.amountPaise || before.method !== body.method) {
          throw new ConflictException('That key already recorded a different payment. Refresh and try again.');
        }
        const owed = await owedOn(client, invoiceId);
        audit({
          action: 'payment.record_replayed',
          entityType: 'payment',
          entityId: before.id,
          branchId: owed?.branchId,
          summary: `Counter payment ${before.receipt_no} sent again; nothing new recorded`,
        });
        return {
          paymentId: before.id,
          receiptNo: before.receipt_no,
          amountPaise: Number(before.amount_paise),
          method: before.method,
          paidOn: before.paid_on,
          invoice: {
            id: invoiceId,
            number: owed?.number ?? '',
            status: owed?.status ?? '',
            outstandingPaise: owed?.outstandingPaise ?? 0,
          },
          replayed: true,
        };
      }

      // Locked: an online capture or a second clerk on the same bill waits its turn.
      const invoice = await owedOn(client, invoiceId);
      if (!invoice) throw new NotFoundException('No such invoice.');
      if (invoice.status === 'void') {
        throw new UnprocessableEntityException('That invoice was voided and cannot be paid.');
      }
      if (invoice.status === 'draft') {
        throw new UnprocessableEntityException('That invoice has not been issued yet, so there is nothing to pay.');
      }
      if (invoice.outstandingPaise <= 0) {
        throw new ConflictException('That invoice is already paid in full.');
      }
      if (body.amountPaise > invoice.outstandingPaise) {
        throw new UnprocessableEntityException(
          `That is more than the ${rupees(invoice.outstandingPaise)} outstanding on this invoice.`,
        );
      }

      // Today's money is stamped now; an earlier day's at noon in India, so the day is never in doubt.
      const { rows } = await client.query<{ id: string; receipt_no: string }>(
        `INSERT INTO payment
           (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
            provider_ref, provider_payload, paid_at, settled_at, idempotency_key)
         SELECT i.tenant_id, i.branch_id, i.id, $2, $3, 'succeeded', 'settled',
                $4, $5::jsonb, at, at, $6
           FROM invoice i,
                LATERAL (SELECT CASE WHEN $7::date = (now() AT TIME ZONE 'Asia/Kolkata')::date THEN now()
                                     ELSE ($7::date + time '12:00') AT TIME ZONE 'Asia/Kolkata' END AS at) t
          WHERE i.id = $1
         RETURNING id, receipt_no`,
        [
          invoiceId,
          body.amountPaise,
          body.method,
          reference,
          JSON.stringify({
            counter: {
              chequeNo: body.chequeNo ?? null,
              bank: body.bank?.trim() ?? null,
              reference: body.method === 'bank_transfer' ? reference : null,
              note: body.note?.trim() || null,
            },
          }),
          key,
          paidOn,
        ],
      );
      const payment = rows[0]!;
      const after = await owedOn(client, invoiceId);

      audit({
        action: 'payment.recorded',
        entityType: 'payment',
        entityId: payment.id,
        branchId: invoice.branchId,
        summary: `Counter payment of ${rupees(body.amountPaise)} by ${METHOD_WORDS[body.method]} against ${invoice.number}, receipt ${payment.receipt_no}`,
        after: {
          invoiceId,
          amountPaise: body.amountPaise,
          method: body.method,
          paidOn,
          reference,
          receiptNo: payment.receipt_no,
          note: body.note?.trim() || null,
        },
      });

      return {
        paymentId: payment.id,
        receiptNo: payment.receipt_no,
        amountPaise: body.amountPaise,
        method: body.method,
        paidOn,
        invoice: {
          id: invoiceId,
          number: invoice.number,
          status: after?.status ?? invoice.status,
          outstandingPaise: after?.outstandingPaise ?? 0,
        },
        replayed: false,
      };
    });
  }
}
