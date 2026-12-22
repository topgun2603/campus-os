import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { RequestContext } from '../database/tenant-context';
import { rupees } from '../finance/finance.service';
import { currentRequestId } from '../observability/request-context';
import { splitTax } from '../tax/invoice-paper';
import { creditNoteDue, creditNoteSeries, nextDocumentNumber } from './course-sales.service';
import type {
  CommissionCreditNote,
  CommissionInvoice,
  CommissionInvoiceLine,
} from './commission-invoices.dto';

/**
 * What the platform's commission invoice calls the service, until a row in
 * platform_invoice_terms says otherwise: other support services n.e.c. The
 * CA must confirm it (owner question A15).
 */
export const DEFAULT_COMMISSION_SAC = '998599';

/** The platform's series, opened on first use when it has none for the year. */
const INVOICE_PREFIX = 'PC';
const CREDIT_NOTE_PREFIX = 'PCN';

const ACTOR = 'Realtime Schools (commission invoicing)';

/**
 * Why a sale has no commission invoice yet, or never will.
 *
 *   issued / credited   done now; `already` when it was done before
 *   no_commission       a zero leg is no supply, so nothing is invoiced
 *   not_required        refunded, but the commission charged no GST to credit
 *   not_paid            the sale has not been paid (or is not a network sale)
 *   seller_gstin        the seller has no GSTIN to invoice; held until it does
 *   platform_gstin      the platform has none recorded; held until it does
 *   no_platform         this deployment has no platform tenant
 */
export type CommissionInvoiceOutcome =
  | 'issued'
  | 'credited'
  | 'already'
  | 'no_commission'
  | 'not_required'
  | 'not_paid'
  | 'seller_gstin'
  | 'platform_gstin'
  | 'no_platform';

interface SellerOrder {
  id: string;
  kind: string;
  status: string;
  invoice_number: string | null;
  invoiced_on: Date | null;
  paid_at: Date | null;
  refund_reason: string | null;
  commission_paise: string;
  commission_tax_paise: string;
  commission_gst_rate_bp: number;
  supplier_gstin: string | null;
  campus_gstin: string | null;
  seller_name: string;
}

interface Platform {
  tenantId: string;
  branchId: string;
  gstin: string | null;
}

/**
 * The platform's tax invoice to a seller for its commission, and the credit
 * note when a refund reverses it (S2-PAY-15, ADR-0015, migration 0116).
 *
 * The facts are the seller's order: the commission and its GST were fixed on
 * course_order when it was opened (0101). The documents are the platform's,
 * in the platform tenant, numbered from the platform's own series by 0016's
 * gapless allocator. The two cannot be one transaction - they are two
 * tenants - so `sync` reads the order in the seller's tenant and then writes
 * in the platform's, and is safe to run any number of times: each sale is
 * invoiced once and credited once, by a lock and, beneath it, by a unique
 * constraint. It is run after every capture and every refund, and an
 * operator can sweep for anything a failure left behind.
 *
 * Gapless under concurrency: a number is taken FOR UPDATE on the series row
 * inside the transaction that writes the document, so a writer that loses a
 * race - or fails for any reason - rolls its number back for the next one.
 *
 * Per sale. Whether the CA wants one invoice per sale or one a month is open
 * (owner question A15); the invoice is a header over lines so a monthly run
 * is a different caller of the same tables.
 */
@Injectable()
export class CommissionInvoicesService {
  private readonly logger = new Logger(CommissionInvoicesService.name);

  constructor(private readonly db: DatabaseService) {}

  /**
   * After a payment moved - captured or refunded - whatever its order now
   * owes in commission documents. Never throws: the payment is already
   * committed, and a document that could not be written is found by the
   * next sync or the operator's sweep.
   */
  async afterPayment(sellerTenantId: string, paymentId: string): Promise<void> {
    try {
      const orderId = await this.db.withTenant(sellerTenantId, async (client) => {
        const { rows } = await client.query<{ course_order_id: string | null }>(
          'SELECT course_order_id FROM payment WHERE id = $1',
          [paymentId],
        );
        return rows[0]?.course_order_id ?? null;
      });
      if (orderId) await this.syncQuietly(sellerTenantId, orderId);
    } catch (error) {
      this.logger.error(`Commission documents for payment ${paymentId}: ${(error as Error).message}`);
    }
  }

  /** `sync`, logging rather than throwing, for callers whose work is done. */
  async syncQuietly(sellerTenantId: string, orderId: string): Promise<CommissionInvoiceOutcome[]> {
    try {
      return await this.sync(sellerTenantId, orderId);
    } catch (error) {
      this.logger.error(
        `Commission documents for order ${orderId} at ${sellerTenantId}: ${(error as Error).message}`,
      );
      return [];
    }
  }

  /**
   * Brings one sale's commission documents up to date with its order: an
   * invoice once it is paid, and a credit note once it is refunded.
   *
   * The seller's tenant id comes from a row the API wrote - the payment the
   * webhook resolved, the purchase in the open tenant, or the caller's own
   * signed-in tenant - never from a request body.
   */
  async sync(sellerTenantId: string, orderId: string): Promise<CommissionInvoiceOutcome[]> {
    const order = await this.db.withTenant(sellerTenantId, async (client) => {
      const { rows } = await client.query<SellerOrder>(
        `SELECT o.id, o.kind, o.status, o.invoice_number, o.invoiced_on, o.paid_at, o.refund_reason,
                o.commission_paise, o.commission_tax_paise, o.commission_gst_rate_bp, o.supplier_gstin,
                (SELECT g.gstin FROM app_campus_gst(o.branch_id) g) AS campus_gstin,
                t.name AS seller_name
           FROM course_order o JOIN tenant t ON t.id = o.tenant_id
          WHERE o.id = $1`,
        [orderId],
      );
      return rows[0];
    });

    if (!order || order.kind !== 'network') return ['not_paid'];
    if (Number(order.commission_paise) <= 0) return ['no_commission'];
    if (!['paid', 'refunded'].includes(order.status) || !order.invoice_number) return ['not_paid'];

    const platform = await this.platform();
    if (!platform) return ['no_platform'];

    const outcomes: CommissionInvoiceOutcome[] = [];
    const invoiced = await this.invoice(platform, sellerTenantId, order);
    outcomes.push(invoiced.outcome);
    if (!invoiced.lineId) return outcomes;

    if (order.status === 'refunded') {
      // The seller's rule (S2-PAY-17): a credit note reverses tax charged on a
      // tax invoice. A commission at 0% GST charged none, so there is none.
      const due = creditNoteDue({ invoice_number: order.invoice_number, gst_rate_bp: order.commission_gst_rate_bp });
      outcomes.push(due ? await this.credit(platform, sellerTenantId, order, invoiced.lineId) : 'not_required');
    }
    return outcomes;
  }

  // --------------------------------------------------------------- reading

  /** A seller's own invoices from the platform. Another seller's are not there. */
  async forSeller(sellerTenantId: string): Promise<CommissionInvoice[]> {
    const platform = await this.platform();
    if (!platform) return [];
    return this.read(platform.tenantId, sellerTenantId, null);
  }

  /** One of the seller's own. Another seller's, or none, is not found. */
  async oneForSeller(sellerTenantId: string, invoiceId: string): Promise<CommissionInvoice> {
    const platform = await this.platform();
    const found = platform ? await this.read(platform.tenantId, sellerTenantId, invoiceId) : [];
    if (!found[0]) throw new NotFoundException('No such commission invoice.');
    return found[0];
  }

  /** Every seller's, for the platform's own people. */
  async all(platformTenantId: string): Promise<CommissionInvoice[]> {
    return this.read(platformTenantId, null, null);
  }

  // ------------------------------------------------------------- internals

  private async platform(): Promise<Platform | null> {
    const tenantId = await this.db.platformTenantId();
    if (!tenantId) return null;
    const find = (client: PoolClient) =>
      client.query<{ id: string; gstin: string | null }>(
        `SELECT b.id, (SELECT g.gstin FROM app_campus_gst(b.id) g) AS gstin
           FROM branch b
          ORDER BY (b.code = 'HQ') DESC, b.created_at
          LIMIT 1`,
      );
    const row = await this.db.withTenant(tenantId, async (client) => (await find(client)).rows[0]);
    if (row) return { tenantId, branchId: row.id, gstin: row.gstin };

    // A platform with no campus has nowhere to file a series. 0114 gave the
    // one that existed then an HQ; this gives a later one the same.
    const made = await this.db.mutateAsTenant(this.context(tenantId), async (client, audit) => {
      await client.query(
        `INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform')
         ON CONFLICT (tenant_id, code) DO NOTHING`,
        [tenantId],
      );
      const found = (await find(client)).rows[0]!;
      audit({
        action: 'branch.created',
        entityType: 'branch',
        entityId: found.id,
        branchId: found.id,
        summary: 'The platform’s HQ campus, for its commission invoice series',
      });
      return found;
    });
    return { tenantId, branchId: made.id, gstin: made.gstin };
  }

  private context(platformTenantId: string): RequestContext {
    const caller = currentContext();
    // A platform operator sweeping is named; a webhook or a seller's refund
    // is the platform acting on its own account, never the seller's user.
    if (caller?.tenantId === platformTenantId) return caller;
    return { tenantId: platformTenantId, actorLabel: ACTOR, requestId: currentRequestId() };
  }

  private async invoice(
    platform: Platform,
    sellerTenantId: string,
    order: SellerOrder,
  ): Promise<{ outcome: CommissionInvoiceOutcome; lineId: string | null }> {
    const existing = await this.lineOf(platform.tenantId, sellerTenantId, order.id);
    if (existing) return { outcome: 'already', lineId: existing };

    const sellerGstin = order.supplier_gstin ?? order.campus_gstin;
    if (!sellerGstin) {
      this.logger.warn(
        `Commission on order ${order.id} at ${sellerTenantId} is not invoiced: the seller has no GSTIN.`,
      );
      return { outcome: 'seller_gstin', lineId: null };
    }
    if (!platform.gstin) {
      this.logger.warn(`Commission on order ${order.id} is not invoiced: the platform has no GSTIN recorded.`);
      return { outcome: 'platform_gstin', lineId: null };
    }
    const platformGstin = platform.gstin;

    const commission = Number(order.commission_paise);
    const tax = Number(order.commission_tax_paise);
    const placeOfSupply = sellerGstin.slice(0, 2);
    const split = splitTax(tax, platformGstin.slice(0, 2) !== placeOfSupply);

    try {
      return await this.db.mutateAsTenant(this.context(platform.tenantId), async (client, audit) => {
        await lockSale(client, sellerTenantId, order.id);
        const raced = await lineIn(client, sellerTenantId, order.id);
        if (raced) {
          audit({
            action: 'platform_commission_invoice.replayed',
            entityType: 'platform_commission_invoice_line',
            entityId: raced,
            branchId: platform.branchId,
            summary: `Order ${order.id} was already invoiced for commission.`,
          });
          return { outcome: 'already' as const, lineId: raced };
        }

        const series = await invoiceSeries(client, platform.branchId);
        const next = await nextDocumentNumber(client, series);
        const sac = await sacInForce(client);

        const { rows } = await client.query<{ id: string; issued_on: Date }>(
          `INSERT INTO platform_commission_invoice
             (tenant_id, branch_id, seller_tenant_id, seller_name, cadence, series_id, serial, number,
              platform_gstin, seller_gstin, place_of_supply, sac, gst_rate_bp,
              commission_paise, tax_paise, cgst_paise, sgst_paise, igst_paise, total_paise)
           VALUES (app_current_tenant_id(), $1, $2, $3, 'per_sale', $4, $5, $6, $7, $8, $9, $10, $11,
                   $12, $13, $14, $15, $16, $17)
           RETURNING id, issued_on`,
          [
            platform.branchId,
            sellerTenantId,
            order.seller_name,
            series,
            next.serial,
            next.number,
            platformGstin,
            sellerGstin,
            placeOfSupply,
            sac,
            order.commission_gst_rate_bp,
            commission,
            tax,
            split.cgstPaise,
            split.sgstPaise,
            split.igstPaise,
            commission + tax,
          ],
        );
        const invoiceId = rows[0]!.id;
        const line = await client.query<{ id: string }>(
          `INSERT INTO platform_commission_invoice_line
             (tenant_id, invoice_id, seller_tenant_id, seller_order_id, seller_invoice_number, sold_on,
              commission_paise, tax_paise)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [
            invoiceId,
            sellerTenantId,
            order.id,
            order.invoice_number,
            order.invoiced_on ?? order.paid_at ?? new Date(),
            commission,
            tax,
          ],
        );

        audit({
          action: 'platform_commission_invoice.issued',
          entityType: 'platform_commission_invoice',
          entityId: invoiceId,
          branchId: platform.branchId,
          summary:
            `Tax invoice ${next.number} to ${order.seller_name} for ${rupees(commission + tax)} ` +
            `of commission on their sale ${order.invoice_number}`,
          after: {
            number: next.number,
            sellerTenantId,
            sellerOrderId: order.id,
            sellerInvoiceNumber: order.invoice_number,
            platformGstin,
            sellerGstin,
            placeOfSupply,
            sac,
            gstRateBp: order.commission_gst_rate_bp,
            commissionPaise: commission,
            taxPaise: tax,
            ...split,
          },
        });
        return { outcome: 'issued' as const, lineId: line.rows[0]!.id };
      });
    } catch (error) {
      // The unique constraint beneath the lock: somebody else invoiced it,
      // and this transaction - its number with it - rolled back.
      if (isUniqueViolation(error)) {
        const line = await this.lineOf(platform.tenantId, sellerTenantId, order.id);
        if (line) return { outcome: 'already', lineId: line };
      }
      throw error;
    }
  }

  private async credit(
    platform: Platform,
    sellerTenantId: string,
    order: SellerOrder,
    lineId: string,
  ): Promise<CommissionInvoiceOutcome> {
    const reason = (order.refund_reason?.trim() ?? '').length >= 3
      ? `Sale refunded: ${order.refund_reason!.trim()}`.slice(0, 200)
      : 'Sale refunded, commission reversed';
    try {
      return await this.db.mutateAsTenant(this.context(platform.tenantId), async (client, audit) => {
        await lockSale(client, sellerTenantId, order.id);
        const { rows: done } = await client.query<{ id: string }>(
          'SELECT id FROM platform_commission_credit_note WHERE line_id = $1',
          [lineId],
        );
        if (done[0]) {
          audit({
            action: 'platform_commission_credit_note.replayed',
            entityType: 'platform_commission_credit_note',
            entityId: done[0].id,
            branchId: platform.branchId,
            summary: `The commission on order ${order.id} was already credited.`,
          });
          return 'already' as const;
        }

        const series = await creditNoteSeries(client, platform.branchId, CREDIT_NOTE_PREFIX);
        const next = await nextDocumentNumber(client, series);
        const { rows } = await client.query<{
          id: string;
          against_invoice_number: string;
          total_paise: string;
        }>(
          `INSERT INTO platform_commission_credit_note
             (tenant_id, branch_id, invoice_id, line_id, seller_tenant_id, seller_order_id,
              series_id, serial, number, reason,
              against_invoice_number, against_issued_on, platform_gstin, seller_gstin, place_of_supply,
              sac, gst_rate_bp, commission_paise, tax_paise, cgst_paise, sgst_paise, igst_paise, total_paise)
           -- The particulars are the invoice's: 0116's trigger copies them
           -- over these placeholders.
           SELECT app_current_tenant_id(), $1, l.invoice_id, l.id, l.seller_tenant_id, l.seller_order_id,
                  $2, $3, $4, $5,
                  '', now()::date, '', '', '', '', 0, 1, 0, 0, 0, 0, 1
             FROM platform_commission_invoice_line l
            WHERE l.id = $6
           RETURNING id, against_invoice_number, total_paise`,
          [platform.branchId, series, next.serial, next.number, reason, lineId],
        );
        const note = rows[0]!;
        audit({
          action: 'platform_commission_credit_note.issued',
          entityType: 'platform_commission_credit_note',
          entityId: note.id,
          branchId: platform.branchId,
          reason,
          summary:
            `Credit note ${next.number} to ${order.seller_name} for ${rupees(Number(note.total_paise))} ` +
            `against commission invoice ${note.against_invoice_number}`,
          after: {
            number: next.number,
            againstInvoiceNumber: note.against_invoice_number,
            sellerTenantId,
            sellerOrderId: order.id,
            totalPaise: Number(note.total_paise),
          },
        });
        return 'credited' as const;
      });
    } catch (error) {
      if (isUniqueViolation(error)) return 'already';
      throw error;
    }
  }

  private async lineOf(platformTenantId: string, sellerTenantId: string, orderId: string): Promise<string | null> {
    return this.db.withTenant(platformTenantId, (client) => lineIn(client, sellerTenantId, orderId));
  }

  private async read(
    platformTenantId: string,
    sellerTenantId: string | null,
    invoiceId: string | null,
  ): Promise<CommissionInvoice[]> {
    return this.db.withTenant(platformTenantId, async (client) => {
      const { rows: invoices } = await client.query<InvoiceRow>(
        `SELECT i.* FROM platform_commission_invoice i
          WHERE ($1::uuid IS NULL OR i.seller_tenant_id = $1)
            AND ($2::uuid IS NULL OR i.id = $2)
          ORDER BY i.issued_on DESC, i.serial DESC
          LIMIT 500`,
        [sellerTenantId, invoiceId],
      );
      if (!invoices.length) return [];
      const ids = invoices.map((i) => i.id);
      const { rows: lines } = await client.query<LineRow>(
        'SELECT * FROM platform_commission_invoice_line WHERE invoice_id = ANY($1::uuid[]) ORDER BY created_at',
        [ids],
      );
      const { rows: notes } = await client.query<NoteRow>(
        'SELECT * FROM platform_commission_credit_note WHERE invoice_id = ANY($1::uuid[]) ORDER BY serial',
        [ids],
      );
      return invoices.map((i) => present(i, lines, notes));
    });
  }
}

// ------------------------------------------------------------------ helpers

/** One sale's documents are written by one transaction at a time. */
async function lockSale(client: PoolClient, sellerTenantId: string, orderId: string): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 15))', [
    `commission:${sellerTenantId}:${orderId}`,
  ]);
}

async function lineIn(client: PoolClient, sellerTenantId: string, orderId: string): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>(
    'SELECT id FROM platform_commission_invoice_line WHERE seller_tenant_id = $1 AND seller_order_id = $2',
    [sellerTenantId, orderId],
  );
  return rows[0]?.id ?? null;
}

/**
 * The platform's invoice series for the financial year, opened when it has
 * none - with last year's prefix and width when there was one - because
 * refusing would leave a commission already taken with no invoice behind it.
 * Its credit notes use the seller's own helper (creditNoteSeries, S2-PAY-17).
 */
async function invoiceSeries(client: PoolClient, branchId: string): Promise<string> {
  const find = () =>
    client.query<{ id: string }>(
      `SELECT id FROM invoice_series
        WHERE branch_id = $1 AND supply = 'taxable' AND financial_year = app_financial_year(now())`,
      [branchId],
    );
  let series = (await find()).rows[0]?.id;
  if (!series) {
    await client.query(
      `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix, width)
       SELECT app_current_tenant_id(), $1, 'taxable', app_financial_year(now()),
              coalesce(last.prefix, $2), coalesce(last.width, 5)
         FROM (SELECT 1) one
         LEFT JOIN LATERAL (
           SELECT prefix, width FROM invoice_series
            WHERE branch_id = $1 AND supply = 'taxable'
            ORDER BY financial_year DESC LIMIT 1
         ) last ON true
       ON CONFLICT (tenant_id, branch_id, supply, financial_year) DO NOTHING`,
      [branchId, INVOICE_PREFIX],
    );
    series = (await find()).rows[0]?.id;
  }
  if (!series) throw new Error(`No platform invoice series for ${branchId}`);
  return series;
}
async function sacInForce(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ sac: string }>(
    `SELECT sac FROM platform_invoice_terms
      WHERE effective_from <= now()
      ORDER BY effective_from DESC
      LIMIT 1`,
  );
  return rows[0]?.sac ?? DEFAULT_COMMISSION_SAC;
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === '23505';
}

interface InvoiceRow {
  id: string;
  seller_tenant_id: string;
  seller_name: string;
  cadence: 'per_sale' | 'monthly';
  number: string;
  issued_on: Date;
  platform_gstin: string;
  seller_gstin: string;
  place_of_supply: string;
  sac: string;
  gst_rate_bp: number;
  commission_paise: string;
  tax_paise: string;
  cgst_paise: string;
  sgst_paise: string;
  igst_paise: string;
  total_paise: string;
}

interface LineRow {
  id: string;
  invoice_id: string;
  seller_order_id: string;
  seller_invoice_number: string;
  sold_on: Date;
  commission_paise: string;
  tax_paise: string;
}

interface NoteRow {
  id: string;
  invoice_id: string;
  line_id: string;
  number: string;
  issued_on: Date;
  reason: string;
  commission_paise: string;
  tax_paise: string;
  cgst_paise: string;
  sgst_paise: string;
  igst_paise: string;
  total_paise: string;
}

function day(value: Date): string {
  // A date column comes back as local midnight; its calendar day is the fact.
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function present(i: InvoiceRow, lines: LineRow[], notes: NoteRow[]): CommissionInvoice {
  const mine: CommissionInvoiceLine[] = lines
    .filter((l) => l.invoice_id === i.id)
    .map((l) => ({
      id: l.id,
      sellerOrderId: l.seller_order_id,
      sellerInvoiceNumber: l.seller_invoice_number,
      soldOn: day(l.sold_on),
      commissionPaise: Number(l.commission_paise),
      taxPaise: Number(l.tax_paise),
    }));
  const credits: CommissionCreditNote[] = notes
    .filter((n) => n.invoice_id === i.id)
    .map((n) => ({
      id: n.id,
      lineId: n.line_id,
      number: n.number,
      issuedOn: day(n.issued_on),
      reason: n.reason,
      commissionPaise: Number(n.commission_paise),
      taxPaise: Number(n.tax_paise),
      cgstPaise: Number(n.cgst_paise),
      sgstPaise: Number(n.sgst_paise),
      igstPaise: Number(n.igst_paise),
      totalPaise: Number(n.total_paise),
    }));
  return {
    id: i.id,
    kind: 'tax_invoice',
    number: i.number,
    issuedOn: day(i.issued_on),
    cadence: i.cadence,
    sellerTenantId: i.seller_tenant_id,
    sellerName: i.seller_name,
    platformGstin: i.platform_gstin,
    sellerGstin: i.seller_gstin,
    placeOfSupply: i.place_of_supply,
    sac: i.sac,
    gstRateBp: i.gst_rate_bp,
    commissionPaise: Number(i.commission_paise),
    taxPaise: Number(i.tax_paise),
    cgstPaise: Number(i.cgst_paise),
    sgstPaise: Number(i.sgst_paise),
    igstPaise: Number(i.igst_paise),
    totalPaise: Number(i.total_paise),
    lines: mine,
    creditNotes: credits,
  };
}
