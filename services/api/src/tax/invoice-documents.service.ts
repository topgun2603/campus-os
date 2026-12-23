import { Injectable, NotFoundException } from '@nestjs/common';
import { CertificateRenderer } from '../certificates/certificate-renderer';
import type { RenderedDocument } from '../certificates/certificate-renderer';
import { PermissionService } from '../authz/permission.service';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { isInterState } from './gstin';
import {
  documentKind,
  paperFilename,
  renderPapers,
  renderReceipt,
  type ReceiptPaper,
  type InvoicePaper,
  type PaperCopies,
  type PaperLanguage,
} from './invoice-paper';

/**
 * The printable invoice, for a fee bill and for a course purchase (S2-PAY-09).
 *
 * Who may read a fee bill is not decided here: the route names the invoice and
 * the permission guard has already walked it back to its child and asked
 * whether the caller reaches them - a guardian their own children, a bursar
 * their campus, the principal the school. Another family's bill, another
 * school's and an id that names nothing are all refused there in one sentence.
 * What is left is reading one invoice under the caller's tenant, so row level
 * security still confines every statement to this school.
 *
 * Nothing is stored. The document is made from the rows each time, and every
 * figure on it is one the database kept: the totals, the tax, the number from
 * its series, and the supplier's GSTIN and place of supply that were fixed when
 * the invoice was issued. A school that re-registers next year does not
 * rewrite last year's page.
 */
@Injectable()
export class InvoiceDocumentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
    private readonly renderer: CertificateRenderer,
  ) {}

  /** A fee bill. A draft is not a bill yet, and is refused as if absent. */
  async feeInvoice(
    tenantId: string,
    invoiceId: string,
    language: PaperLanguage,
    format: 'html' | 'pdf',
    copies: PaperCopies = 'one',
  ): Promise<RenderedDocument> {
    const paper = await this.db.withTenant(tenantId, async (client) => {
      const one = await this.feePaper(client, invoiceId);
      if (!one) throw new NotFoundException('No such invoice.');
      return one;
    });
    return this.make([paper], language, format, copies, paperFilename(paper.number, format));
  }

  /**
   * Every bill of one pupil's academic year, a page each, oldest instalment
   * first (S4-API-132): what an office prints to hand a family their year.
   * The reach is the pupil's, checked by the route as for one bill.
   */
  async studentBills(
    tenantId: string,
    studentId: string,
    academicYear: string,
    language: PaperLanguage,
    format: 'html' | 'pdf',
    copies: PaperCopies = 'one',
  ): Promise<RenderedDocument> {
    const { papers, admissionNo } = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string; admission_no: string }>(
        `SELECT i.id, st.admission_no
           FROM invoice i JOIN student st ON st.id = i.student_id
          WHERE i.student_id = $1 AND i.academic_year = $2 AND i.status <> 'draft'
          ORDER BY i.instalment_no, i.issued_on, i.number`,
        [studentId, academicYear],
      );
      if (!rows.length) throw new NotFoundException('This pupil has no bills in that academic year.');
      const out: InvoicePaper[] = [];
      for (const r of rows) {
        const p = await this.feePaper(client, r.id);
        if (p) out.push(p);
      }
      return { papers: out, admissionNo: rows[0]?.admission_no ?? 'pupil' };
    });
    const name = `bills-${admissionNo}-${academicYear}`;
    return this.make(papers, language, format, copies, paperFilename(name, format), name);
  }

  /**
   * A fee receipt for one payment (S4-API-133). Only money that arrived and
   * was given a receipt number is a receipt: a failed, pending or unnumbered
   * payment is not found. What the bill still owes counts this payment and
   * every one before it, not those after, so a receipt reprinted next year
   * says what it said the day it was handed over.
   */
  async receipt(
    tenantId: string,
    paymentId: string,
    language: PaperLanguage,
    format: 'html' | 'pdf',
    copies: PaperCopies = 'one',
  ): Promise<RenderedDocument> {
    const receipt = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<ReceiptRow>(
        `SELECT p.receipt_no, (coalesce(p.paid_at, p.created_at) AT TIME ZONE 'Asia/Kolkata')::date::text AS paid_on,
                p.method, p.amount_paise, p.status, coalesce(p.transfer_ref, p.provider_ref) AS reference,
                i.number AS invoice_number, i.academic_year, i.instalment_no, i.net_paise, fs.instalments,
                i.supplier_gstin,
                t.name AS school_name, b.name AS campus_name, b.address AS campus_address,
                coalesce(b.board, t.board) AS board,
                st.full_name AS pupil_name, st.admission_no, st.emergency_contact_name,
                c.name AS class_name, sec.name AS section_name,
                (SELECT coalesce(sum(q.amount_paise), 0) FROM payment q
                  WHERE q.invoice_id = p.invoice_id AND q.status = 'succeeded'
                    AND (coalesce(q.paid_at, q.created_at), q.id) <= (coalesce(p.paid_at, p.created_at), p.id))::text AS paid_so_far
           FROM payment p
           JOIN invoice i ON i.id = p.invoice_id
           JOIN tenant t ON t.id = p.tenant_id
           JOIN branch b ON b.id = i.branch_id
           JOIN student st ON st.id = i.student_id
           LEFT JOIN section sec ON sec.id = st.section_id
           LEFT JOIN class c ON c.id = sec.class_id
           LEFT JOIN fee_structure fs ON fs.id = i.structure_id
          WHERE p.id = $1 AND p.receipt_no IS NOT NULL AND p.status IN ('succeeded', 'refunded')`,
        [paymentId],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such receipt.');
      const net = Number(row.net_paise);
      const paper: ReceiptPaper = {
        receiptNo: row.receipt_no,
        paidOn: row.paid_on,
        schoolName: row.school_name,
        campusName: row.campus_name,
        campusAddress: row.campus_address,
        board: row.board,
        supplierGstin: row.supplier_gstin,
        pupilName: row.pupil_name,
        admissionNo: row.admission_no,
        className: row.class_name ? `${row.class_name}${row.section_name ? ` - ${row.section_name}` : ''}` : null,
        receivedFrom: row.emergency_contact_name,
        invoiceNumber: row.invoice_number,
        academicYear: row.academic_year,
        instalmentNo: row.instalment_no,
        instalments: row.instalments,
        method: row.method,
        reference: row.reference,
        amountPaise: Number(row.amount_paise),
        billTotalPaise: net,
        balanceAfterPaise: Math.max(0, net - Number(row.paid_so_far)),
        refunded: row.status === 'refunded',
      };
      return paper;
    });
    const html = renderReceipt(receipt, language, copies);
    const filename = paperFilename(receipt.receiptNo, format);
    if (format === 'pdf') {
      return this.renderer.htmlToPdf(
        html,
        filename,
        'This deployment prints receipts as HTML. PDF needs the render service, which runs ' +
          'Chromium in its own container - see S2-API-04 in the backlog. The HTML is the ' +
          'same document and prints from any browser.',
      );
    }
    return { contentType: 'text/html; charset=utf-8', body: Buffer.from(html, 'utf8'), filename };
  }

  /** One fee bill as the page draws it, or null for a draft or nothing. */
  private async feePaper(client: PoolClient, invoiceId: string): Promise<InvoicePaper | null> {
    const { rows } = await client.query<FeeRow>(
      `SELECT i.number, i.issued_on::text AS issued_on, i.due_on::text AS due_on,
              i.status, i.gross_paise, i.concession_paise, i.net_paise, i.paid_paise, i.tax_paise,
              i.supplier_gstin, i.place_of_supply, s.supply,
              i.academic_year, i.instalment_no, fs.instalments,
              t.name AS school_name, b.name AS campus_name, b.address AS campus_address,
              coalesce(b.board, t.board) AS board,
              st.full_name AS student_name, st.admission_no, st.roll_number,
              st.emergency_contact_name, st.emergency_contact_phone,
              c.name AS class_name, sec.name AS section_name,
              i.due_on < (now() AT TIME ZONE 'Asia/Kolkata')::date AS past_due
         FROM invoice i
         JOIN tenant t ON t.id = i.tenant_id
         JOIN branch b ON b.id = i.branch_id
         JOIN student st ON st.id = i.student_id
         LEFT JOIN section sec ON sec.id = st.section_id
         LEFT JOIN class c ON c.id = sec.class_id
         LEFT JOIN fee_structure fs ON fs.id = i.structure_id
         LEFT JOIN invoice_series s ON s.id = i.series_id
        WHERE i.id = $1 AND i.status <> 'draft'`,
      [invoiceId],
    );
    const row = rows[0];
    if (!row) return null;

    const lines = await client.query<{ description: string; amount_paise: string }>(
      `SELECT l.description, l.amount_paise
         FROM invoice_line l
         JOIN fee_head h ON h.id = l.fee_head_id
        WHERE l.invoice_id = $1
        ORDER BY h.ordinal, h.name, l.description`,
      [invoiceId],
    );
    // Each concession by the scheme it came from; one granted by hand is named by its kind.
    const concessions = await client.query<{ label: string; amount_paise: string }>(
      `SELECT coalesce(cs.name, initcap(replace(ic.kind, '_', ' '))) AS label, sum(ic.amount_paise)::text AS amount_paise
         FROM invoice_concession ic
         LEFT JOIN fee_concession_scheme cs ON cs.id = ic.scheme_id
        WHERE ic.invoice_id = $1
        GROUP BY 1 ORDER BY 1`,
      [invoiceId],
    );
    /*
     * What came in. A returned cheque is listed, struck through, so the paper
     * a family holds explains the gap; a failed card or UPI attempt never
     * left their account and is not listed, and a pending one has not landed.
     */
    const payments = await client.query<{ paid_on: string; receipt_no: string | null; method: string; amount_paise: string; status: string }>(
      `SELECT (coalesce(p.paid_at, p.created_at) AT TIME ZONE 'Asia/Kolkata')::date::text AS paid_on,
              p.receipt_no, p.method, p.amount_paise, p.status
         FROM payment p
        WHERE p.invoice_id = $1
          AND (p.status = 'succeeded' OR (p.status = 'failed' AND p.method = 'cheque'))
        ORDER BY coalesce(p.paid_at, p.created_at), p.receipt_no`,
      [invoiceId],
    );

    const tax = Number(row.tax_paise);
    const kind = documentKind(row.supply, tax);
    const taxed = kind === 'tax_invoice';
    const net = Number(row.net_paise);
    const paid = Number(row.paid_paise);
    const owed = Math.max(0, net - paid);
    const standing: InvoicePaper['standing'] =
      row.status === 'void' ? null
      : owed === 0 ? 'paid'
      : row.past_due ? 'overdue'
      : paid > 0 ? 'part_paid'
      : null;
    return {
      kind,
      number: row.number,
      issuedOn: row.issued_on,
      dueOn: row.due_on,
      schoolName: row.school_name,
      campusName: row.campus_name,
      supplierGstin: row.supplier_gstin,
      placeOfSupply: taxed ? row.place_of_supply : null,
      billedTo: row.student_name,
      billedToDetail: row.admission_no,
      lines: lines.rows.map((l) => ({
        description: l.description,
        hsnSac: null,
        quantity: 1,
        amountPaise: Number(l.amount_paise),
      })),
      concessionPaise: Number(row.concession_paise),
      // The bill is owed at `net`, so tax charged on it is inside it.
      // Nothing writes a tax figure on a fee bill yet; ADR-0012 asks the CA.
      taxPaise: taxed ? tax : 0,
      gstRateBp: null,
      interState: taxed ? isInterState(row.supplier_gstin, row.place_of_supply) : null,
      totalPaise: net,
      paidPaise: paid,
      stamp: row.status === 'void' ? 'void' : null,
      campusAddress: row.campus_address,
      board: row.board,
      term: { instalmentNo: row.instalment_no, of: row.instalments, academicYear: row.academic_year },
      pupil: {
        className: row.class_name ? `${row.class_name}${row.section_name ? ` - ${row.section_name}` : ''}` : null,
        rollNo: row.roll_number,
        guardian: row.emergency_contact_name,
        phone: row.emergency_contact_phone,
      },
      grossPaise: Number(row.gross_paise),
      concessions: concessions.rows.map((c) => ({ label: c.label, amountPaise: Number(c.amount_paise) })),
      payments: payments.rows.map((p) => ({
        paidOn: p.paid_on,
        receiptNo: p.receipt_no,
        method: p.method,
        amountPaise: Number(p.amount_paise),
        returned: p.status === 'failed',
      })),
      standing,
    };
  }

  /**
   * A course purchase: the buyer's own, or any at all for finance - the same
   * reach as reading the purchase (`PurchasesService.get`). Anybody else is
   * told there is no such purchase, which is also the answer for an id that
   * names nothing. A purchase not yet invoiced has nothing to print.
   */
  async coursePurchase(
    tenantId: string,
    userId: string,
    orderId: string,
    language: PaperLanguage,
    format: 'html' | 'pdf',
  ): Promise<RenderedDocument> {
    const finance = await this.permissions.isAllowed({
      tenantId,
      userId,
      module: 'invoicing_payments',
      level: 'R',
      unscoped: true,
    });
    const paper = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<OrderRow>(
        `SELECT o.invoice_number, o.invoiced_on::text AS invoiced_on, o.status, o.seats,
                o.price_paise, o.gst_rate_bp, o.tax_paise, o.total_paise,
                o.hsn_sac, o.supplier_gstin, o.place_of_supply, s.supply,
                c.title AS course_title, t.name AS school_name, b.name AS campus_name,
                u.full_name AS buyer_name
           FROM course_order o
           JOIN course c ON c.id = o.course_id
           JOIN tenant t ON t.id = o.tenant_id
           JOIN branch b ON b.id = o.branch_id
           LEFT JOIN invoice_series s ON s.id = o.series_id
           LEFT JOIN app_user u ON u.id = o.buyer_user_id
          WHERE o.id = $1
            AND o.invoice_number IS NOT NULL
            AND ($2::boolean OR o.buyer_user_id = $3)`,
        [orderId, finance, userId],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such purchase.');

      const tax = Number(row.tax_paise);
      const kind = documentKind(row.supply, tax);
      const taxed = kind === 'tax_invoice';
      const paper: InvoicePaper = {
        kind,
        number: row.invoice_number,
        issuedOn: row.invoiced_on ?? '',
        dueOn: null,
        schoolName: row.school_name,
        campusName: row.campus_name,
        supplierGstin: row.supplier_gstin,
        placeOfSupply: taxed ? row.place_of_supply : null,
        billedTo: row.buyer_name ?? '',
        billedToDetail: null,
        lines: [
          {
            description: row.course_title,
            hsnSac: row.hsn_sac,
            quantity: row.seats,
            amountPaise: Number(row.price_paise),
          },
        ],
        concessionPaise: 0,
        taxPaise: taxed ? tax : 0,
        gstRateBp: taxed ? row.gst_rate_bp : null,
        interState: taxed ? isInterState(row.supplier_gstin, row.place_of_supply) : null,
        totalPaise: Number(row.total_paise),
        // A purchase is invoiced when it is paid, so what it came to is what
        // was paid; "balance due" would be a line of zero.
        paidPaise: 0,
        stamp: row.status === 'refunded' ? 'refunded' : null,
      };
      return paper;
    });
    return this.make([paper], language, format, 'one', paperFilename(paper.number, format));
  }

  private make(
    papers: InvoicePaper[],
    language: PaperLanguage,
    format: 'html' | 'pdf',
    copies: PaperCopies,
    filename: string,
    title?: string,
  ): Promise<RenderedDocument> {
    const html = renderPapers(papers, language, copies, title);
    if (format === 'pdf') {
      return this.renderer.htmlToPdf(
        html,
        filename,
        'This deployment prints invoices as HTML. PDF needs the render service, which runs ' +
          'Chromium in its own container - see S2-API-04 in the backlog. The HTML is the ' +
          'same document and prints from any browser.',
      );
    }
    return Promise.resolve({
      contentType: 'text/html; charset=utf-8',
      body: Buffer.from(html, 'utf8'),
      filename,
    });
  }

}

interface FeeRow {
  number: string;
  issued_on: string;
  due_on: string;
  status: string;
  concession_paise: string;
  net_paise: string;
  paid_paise: string;
  tax_paise: string;
  supplier_gstin: string | null;
  place_of_supply: string | null;
  supply: string | null;
  school_name: string;
  campus_name: string;
  student_name: string;
  admission_no: string;
  gross_paise: string;
  academic_year: string;
  instalment_no: number;
  instalments: number | null;
  campus_address: string | null;
  board: string | null;
  roll_number: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  class_name: string | null;
  section_name: string | null;
  past_due: boolean;
}

interface OrderRow {
  invoice_number: string;
  invoiced_on: string | null;
  status: string;
  seats: number;
  price_paise: string;
  gst_rate_bp: number;
  tax_paise: string;
  total_paise: string;
  hsn_sac: string;
  supplier_gstin: string | null;
  place_of_supply: string | null;
  supply: string | null;
  course_title: string;
  school_name: string;
  campus_name: string;
  buyer_name: string | null;
}

interface ReceiptRow {
  receipt_no: string;
  paid_on: string;
  method: string;
  amount_paise: string;
  status: string;
  reference: string | null;
  invoice_number: string;
  academic_year: string;
  instalment_no: number;
  net_paise: string;
  instalments: number | null;
  supplier_gstin: string | null;
  school_name: string;
  campus_name: string;
  campus_address: string | null;
  board: string | null;
  pupil_name: string;
  admission_no: string | null;
  emergency_contact_name: string | null;
  class_name: string | null;
  section_name: string | null;
  paid_so_far: string;
}
