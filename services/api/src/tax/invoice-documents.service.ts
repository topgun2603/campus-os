import { Injectable, NotFoundException } from '@nestjs/common';
import { CertificateRenderer } from '../certificates/certificate-renderer';
import type { RenderedDocument } from '../certificates/certificate-renderer';
import { PermissionService } from '../authz/permission.service';
import { DatabaseService } from '../database/database.service';
import { isInterState } from './gstin';
import {
  documentKind,
  paperFilename,
  renderPaper,
  type InvoicePaper,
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
  ): Promise<RenderedDocument> {
    const paper = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<FeeRow>(
        `SELECT i.number, i.issued_on::text AS issued_on, i.due_on::text AS due_on,
                i.status, i.concession_paise, i.net_paise, i.paid_paise, i.tax_paise,
                i.supplier_gstin, i.place_of_supply, s.supply,
                t.name AS school_name, b.name AS campus_name,
                st.full_name AS student_name, st.admission_no
           FROM invoice i
           JOIN tenant t ON t.id = i.tenant_id
           JOIN branch b ON b.id = i.branch_id
           JOIN student st ON st.id = i.student_id
           LEFT JOIN invoice_series s ON s.id = i.series_id
          WHERE i.id = $1 AND i.status <> 'draft'`,
        [invoiceId],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such invoice.');

      const lines = await client.query<{ description: string; amount_paise: string }>(
        `SELECT l.description, l.amount_paise
           FROM invoice_line l
           JOIN fee_head h ON h.id = l.fee_head_id
          WHERE l.invoice_id = $1
          ORDER BY h.ordinal, h.name, l.description`,
        [invoiceId],
      );

      const tax = Number(row.tax_paise);
      const kind = documentKind(row.supply, tax);
      const taxed = kind === 'tax_invoice';
      const paper: InvoicePaper = {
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
        totalPaise: Number(row.net_paise),
        paidPaise: Number(row.paid_paise),
        stamp: row.status === 'void' ? 'void' : null,
      };
      return paper;
    });
    return this.make(paper, language, format);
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
    return this.make(paper, language, format);
  }

  private make(
    paper: InvoicePaper,
    language: PaperLanguage,
    format: 'html' | 'pdf',
  ): Promise<RenderedDocument> {
    const html = renderPaper(paper, language);
    if (format === 'pdf') {
      return this.renderer.htmlToPdf(
        html,
        paperFilename(paper.number, 'pdf'),
        'This deployment prints invoices as HTML. PDF needs the render service, which runs ' +
          'Chromium in its own container - see S2-API-04 in the backlog. The HTML is the ' +
          'same document and prints from any browser.',
      );
    }
    return Promise.resolve({
      contentType: 'text/html; charset=utf-8',
      body: Buffer.from(html, 'utf8'),
      filename: paperFilename(paper.number, 'html'),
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
