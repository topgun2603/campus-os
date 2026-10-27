import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { money } from './finance.service';
import { LIVE_ORDER_MINUTES, ORDERLESS_LIVE_SECONDS } from '../payments/owed';
import type {
  StudentFeesQuery,
  StudentInvoice,
  StudentPaymentInProgress,
  StudentReceipt,
} from './finance.dto';

/**
 * One child's bills and receipts (S2-API-21).
 *
 * Whose child is not decided here. The route names the child, and the
 * permission guard has already asked whether the caller reaches them - a
 * guardian their own children, a bursar their campus, the principal the
 * school - before anything is read. Another family's child, another
 * school's and an id that names nobody are all refused there, in one
 * sentence. What is left is reading one child's rows, under the caller's
 * tenant, so row level security still confines every statement to this
 * school whatever id was sent.
 *
 * Every figure is the database's. `net_paise` and `paid_paise` are kept by
 * a trigger from the lines, the concessions and the succeeded payments, so
 * nothing here adds anything up: a total computed twice is a total that
 * can disagree with itself in front of a parent.
 */
@Injectable()
export class StudentFeesService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * The child's invoices, newest due first.
   *
   * Drafts are left out: a draft has not been issued, so it is not yet a
   * bill anybody owes, and showing a family an amount the school is still
   * deciding is how a parent pays the wrong figure. Voided bills stay in -
   * a family that was sent one should be able to see that it was withdrawn
   * - with nothing owed on them. The reason for the void is not sent: it is
   * the office's note, written for an auditor rather than a family.
   */
  async invoices(tenantId: string, query: StudentFeesQuery): Promise<StudentInvoice[]> {
    const params: unknown[] = [query.studentId];
    const year = query.academicYear ? ` AND i.academic_year = $${params.push(query.academicYear)}` : '';

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<InvoiceRow>(
        `SELECT i.id, i.student_id, i.number, i.academic_year, i.instalment_no,
                i.issued_on::text AS issued_on, i.due_on::text AS due_on,
                i.net_paise, i.paid_paise, i.status,
                ${TITLE} AS title
           FROM invoice i
          WHERE i.student_id = $1
            AND i.status <> 'draft'${year}
          ORDER BY i.due_on DESC, i.number DESC`,
        params,
      );
      return rows.map(toInvoice);
    });
  }

  /**
   * Money that arrived against the child's invoices, newest first.
   *
   * Only `succeeded` and `refunded`. A pending payment is a checkout somebody
   * opened - perhaps closed again without paying - and a failed one is an
   * attempt that took nothing; listing either as a receipt would tell a
   * family money moved when it did not. A refunded payment stays, because
   * the family did pay it and was paid back, and both are facts they may be
   * asked about.
   *
   * Payments with no invoice - the rupee that registers a UPI mandate - and
   * course purchases are not fee receipts and are not here.
   */
  async receipts(tenantId: string, query: StudentFeesQuery): Promise<StudentReceipt[]> {
    const params: unknown[] = [query.studentId];
    const year = query.academicYear ? ` AND i.academic_year = $${params.push(query.academicYear)}` : '';

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<ReceiptRow>(
        `SELECT p.id, p.invoice_id, i.number AS invoice_number, ${TITLE} AS invoice_title,
                p.amount_paise, p.method, p.status, p.paid_at, p.provider_ref, p.receipt_no
           FROM payment p
           JOIN invoice i ON i.id = p.invoice_id
          WHERE i.student_id = $1
            AND p.status IN ('succeeded', 'refunded')${year}
          ORDER BY p.paid_at DESC NULLS LAST, p.created_at DESC, p.id`,
        params,
      );
      return rows.map(toReceipt);
    });
  }

  /**
   * Payments against the child's invoices that have not finished, oldest
   * first (S2-PAY-12).
   *
   * The same predicate owed.ts counts against a bill, on purpose: what the
   * family is shown as in progress is exactly what the server holds back
   * when they ask to pay the rest, so the two can never disagree in front of
   * them. An order abandoned at the checkout stops holding the bill after
   * LIVE_ORDER_MINUTES and drops off here at the same moment.
   *
   * Never a failed attempt. It took nothing, and listing it would tell a
   * family something went wrong with money that never moved.
   */
  async inProgress(tenantId: string, query: StudentFeesQuery): Promise<StudentPaymentInProgress[]> {
    const params: unknown[] = [query.studentId, LIVE_ORDER_MINUTES, ORDERLESS_LIVE_SECONDS];
    const year = query.academicYear ? ` AND i.academic_year = $${params.push(query.academicYear)}` : '';

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<InProgressRow>(
        `SELECT p.id, p.invoice_id, i.number AS invoice_number, ${TITLE} AS invoice_title,
                p.amount_paise, p.method, p.created_at,
                p.created_at + make_interval(mins => $2) AS holds_until
           FROM payment p
           JOIN invoice i ON i.id = p.invoice_id
          WHERE i.student_id = $1
            AND p.status = 'pending'
            AND p.created_at > now() - make_interval(mins => $2)
            AND (p.provider_ref IS NOT NULL OR p.created_at > now() - make_interval(secs => $3))${year}
          ORDER BY p.created_at, p.id`,
        params,
      );
      return rows.map((row) => ({
        id: row.id,
        invoiceId: row.invoice_id,
        invoiceNumber: row.invoice_number,
        invoiceTitle: row.invoice_title,
        amount: money(Number(row.amount_paise)),
        method: row.method,
        startedAt: row.created_at.toISOString(),
        holdsUntil: row.holds_until.toISOString(),
      }));
    });
  }
}

interface InProgressRow {
  id: string;
  invoice_id: string;
  invoice_number: string;
  invoice_title: string;
  amount_paise: string;
  method: string;
  created_at: Date;
  holds_until: Date;
}

/**
 * What a bill is for, from its own lines, in the order the school's fee slip
 * prints its heads. The descriptions are the ones copied onto the invoice
 * when it was raised, not the heads' current names: a school renaming "Lab"
 * next year must not rewrite this year's bills.
 */
const TITLE = `coalesce(
  (SELECT string_agg(l.description, ' + ' ORDER BY h.ordinal, h.name, l.description)
     FROM invoice_line l
     JOIN fee_head h ON h.id = l.fee_head_id
    WHERE l.invoice_id = i.id),
  'Instalment ' || i.instalment_no)`;

interface InvoiceRow {
  id: string;
  student_id: string;
  number: string;
  academic_year: string;
  instalment_no: number;
  issued_on: string;
  due_on: string;
  net_paise: string;
  paid_paise: string;
  status: string;
  title: string;
}

function toInvoice(row: InvoiceRow): StudentInvoice {
  const net = Number(row.net_paise);
  const paid = Number(row.paid_paise);
  const owed = row.status === 'void' ? 0 : Math.max(0, net - paid);
  return {
    id: row.id,
    studentId: row.student_id,
    number: row.number,
    title: row.title,
    academicYear: row.academic_year,
    instalmentNo: row.instalment_no,
    issuedOn: row.issued_on,
    dueOn: row.due_on,
    net: money(net),
    paid: money(paid),
    owed: money(owed),
    status: row.status,
    payable: (row.status === 'issued' || row.status === 'part_paid') && owed > 0,
  };
}

interface ReceiptRow {
  id: string;
  invoice_id: string;
  invoice_number: string;
  invoice_title: string;
  amount_paise: string;
  method: string;
  status: string;
  paid_at: Date | null;
  provider_ref: string | null;
  receipt_no: string | null;
}

function toReceipt(row: ReceiptRow): StudentReceipt {
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number,
    invoiceTitle: row.invoice_title,
    amount: money(Number(row.amount_paise)),
    method: row.method,
    status: row.status,
    paidAt: row.paid_at?.toISOString() ?? null,
    reference: row.provider_ref,
    receiptNo: row.receipt_no,
  };
}
