import { ConflictException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';

/**
 * A charged kit line becomes a fee due (S4-API-87, 0288).
 *
 * **Through the fee flow, not beside it.** A pupil's hand-out that includes
 * charged lines raises one ordinary fee invoice, inside the hand-out's own
 * transaction: numbered from the campus's exempt series by invoice_next_number
 * (0016), one line per charged hand-out row on the school's "Books and kit" head,
 * totals derived by 0011's trigger. The parent pays it as any fee, to the school;
 * nothing here writes a payment, a ledger posting or an escrow row.
 *
 * **GST: none beyond the head's own rules.** Fee invoices carry no GST arithmetic
 * anywhere in the API, and no ADR decides the rate on books or stationery. The
 * head is created exempt, and if a school has marked it taxable the hand-out is
 * refused rather than issuing a tax invoice with no tax on it (ADR-0012: a
 * taxable invoice is refused without its particulars, never issued without them).
 *
 * **Undo before payment removes the line; after payment it is refused.** See
 * cancelKitCharge.
 */

export const KIT_HEAD_KEY = 'books_and_kit';
const KIT_HEAD_NAME = 'Books and kit';
/**
 * Days to pay. Nothing in the schema records a school's usual due days for a fee
 * (a structure line carries its own due date, chosen per instalment), so a kit
 * bill is due 15 days after it is issued. Counted from the day it is issued, not
 * from a back-dated hand-out day, so a bill is never overdue the day it is sent.
 */
export const KIT_DUE_DAYS = 15;

export interface KitChargeInput {
  handoutId: string;
  itemName: string;
  qty: number;
  unitPricePaise: number;
}

export interface KitBillContext {
  tenantId: string;
  branchId: string;
  studentId: string;
  studentName: string;
  kitLabel: string;
  academicYear: string;
  /** The day the invoice is issued (today, IST). */
  today: string;
}

export interface KitBill {
  invoiceId: string;
  number: string;
  totalPaise: number;
  dueOn: string;
}

/** Exact rupees, with paise only when there are some: ₹350, ₹12,34,567.50. */
export function inr(paise: number): string {
  const whole = Math.trunc(paise / 100);
  const rest = paise % 100;
  return `₹${whole.toLocaleString('en-IN')}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}

/** The school's "Books and kit" head, created the first time it is needed; the school may rename it. */
async function kitHead(
  client: PoolClient,
  audit: AuditRecorder,
  tenantId: string,
): Promise<{ id: string; name: string; taxable: boolean }> {
  const { rows: made } = await client.query<{ id: string }>(
    `INSERT INTO fee_head (tenant_id, key, name, ordinal)
     VALUES ($1, $2, $3, 90)
     ON CONFLICT (tenant_id, key) DO NOTHING
     RETURNING id`,
    [tenantId, KIT_HEAD_KEY, KIT_HEAD_NAME],
  );
  if (made[0]) {
    audit({
      action: 'fees.head_created',
      entityType: 'fee_head',
      entityId: made[0].id,
      summary: `Fee head "${KIT_HEAD_NAME}" created for charged kit items`,
      after: { key: KIT_HEAD_KEY, name: KIT_HEAD_NAME, taxable: false },
    });
  }
  const { rows } = await client.query<{ id: string; name: string; taxable: boolean }>(
    'SELECT id, name, taxable FROM fee_head WHERE key = $1',
    [KIT_HEAD_KEY],
  );
  return rows[0] as { id: string; name: string; taxable: boolean };
}

/** The campus's exempt fee series for this financial year, carried forward from last year's if need be. */
export async function exemptSeries(client: PoolClient, branchId: string, on?: string): Promise<string> {
  // The financial year of the invoice's own date (S4-API-123): a fee run
  // backdated to June 2024 is numbered in 2024-25, not in today's year.
  const year = on ? '$2::date' : 'now()';
  const args = on ? [branchId, on] : [branchId];
  const find = () =>
    client.query<{ id: string }>(
      `SELECT id FROM invoice_series
        WHERE branch_id = $1 AND supply = 'exempt' AND financial_year = app_financial_year(${year})`,
      args,
    );
  let series = (await find()).rows[0]?.id;
  if (!series) {
    await client.query(
      `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix, width)
       SELECT tenant_id, branch_id, supply, app_financial_year(${year}), prefix, width
         FROM invoice_series
        WHERE branch_id = $1 AND supply = 'exempt'
        ORDER BY financial_year DESC
        LIMIT 1
       ON CONFLICT (tenant_id, branch_id, supply, financial_year) DO NOTHING`,
      args,
    );
    series = (await find()).rows[0]?.id;
  }
  if (!series) {
    throw new ConflictException(
      'This campus has no invoice series for fees, so charged items cannot be billed. ' +
        'Set one up under Settings, Invoice series, or hand out only the free items.',
    );
  }
  return series;
}

/**
 * One invoice for one pupil's hand-out request, one line per charged row, inside
 * the caller's transaction. Throws (and the caller rolls back) rather than hand
 * over a charged item that could not be billed.
 */
export async function billKitHandout(
  client: PoolClient,
  audit: AuditRecorder,
  ctx: KitBillContext,
  charges: KitChargeInput[],
): Promise<KitBill | null> {
  if (!charges.length) return null;
  const head = await kitHead(client, audit, ctx.tenantId);
  if (head.taxable) {
    throw new ConflictException(
      `The "${head.name}" fee head is marked taxable, and fee invoices do not work out GST, so charged items cannot be billed. ` +
        'Mark the head exempt if the school does not charge GST on them, or hand out only the free items.',
    );
  }
  const series = await exemptSeries(client, ctx.branchId);
  const { rows: numbered } = await client.query<{ serial: number; number: string }>(
    'SELECT serial, number FROM invoice_next_number($1)',
    [series],
  );
  const next = numbered[0];
  if (!next) throw new Error(`Invoice series ${series} returned no number`);

  const { rows: inserted } = await client.query<{ id: string; due_on: string }>(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, structure_id, academic_year, instalment_no,
        issued_on, due_on, status, series_id, serial, purpose)
     VALUES ($1, $2, $3, $4, NULL, $5, 1, $6::date, $6::date + $7::int, 'issued', $8, $9, 'kit')
     RETURNING id, to_char(due_on, 'YYYY-MM-DD') AS due_on`,
    [ctx.tenantId, ctx.branchId, ctx.studentId, next.number, ctx.academicYear, ctx.today, KIT_DUE_DAYS, series, next.serial],
  );
  const invoice = inserted[0] as { id: string; due_on: string };

  let total = 0;
  const lines: { handoutId: string; item: string; qty: number; unitPricePaise: number; amountPaise: number }[] = [];
  for (const c of charges) {
    const amount = c.qty * c.unitPricePaise;
    total += amount;
    const { rows: line } = await client.query<{ id: string }>(
      `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise, kit_handout_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        ctx.tenantId,
        invoice.id,
        head.id,
        `${head.name}: ${c.itemName} x ${c.qty} at ${inr(c.unitPricePaise)}`.slice(0, 500),
        amount,
        c.handoutId,
      ],
    );
    await client.query(
      `INSERT INTO kit_handout_charge
         (tenant_id, branch_id, kit_handout_id, invoice_id, invoice_line_id, qty, unit_price_paise, amount_paise)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [ctx.tenantId, ctx.branchId, c.handoutId, invoice.id, (line[0] as { id: string }).id, c.qty, c.unitPricePaise, amount],
    );
    lines.push({ handoutId: c.handoutId, item: c.itemName, qty: c.qty, unitPricePaise: c.unitPricePaise, amountPaise: amount });
  }

  audit({
    action: 'fees.kit_invoice_issued',
    entityType: 'invoice',
    entityId: invoice.id,
    branchId: ctx.branchId,
    summary: `Invoice ${next.number} issued to ${ctx.studentName} for ${inr(total)} of ${ctx.kitLabel}, due ${invoice.due_on}`,
    after: { number: next.number, studentId: ctx.studentId, netPaise: total, dueOn: invoice.due_on, purpose: 'kit', lines },
  });
  return { invoiceId: invoice.id, number: next.number, totalPaise: total, dueOn: invoice.due_on };
}

/**
 * Taking a charged hand-out back, inside the undo's transaction, before anything
 * else is written.
 *
 * The invoice is locked first, which also holds off a payment being written
 * against it until this commits (a payment's foreign key needs a share lock on
 * the invoice row).
 *
 * - Money arrived against the invoice (a succeeded payment): refused. A refund
 *   is the fee flow's to make, by a person, and then the undo can be tried again.
 * - A payment is in progress (pending): refused, so a parent cannot pay a total
 *   that is about to change.
 * - Otherwise the charge is cancelled. When other lines remain on the invoice the
 *   line is deleted and 0011's trigger recomputes the totals; when it is the last
 *   line, the invoice is voided with the undo's reason instead, and keeps the line
 *   so the voided bill still says what it was for.
 *
 * Returns nothing when the hand-out was never charged.
 */
export async function cancelKitCharge(
  client: PoolClient,
  audit: AuditRecorder,
  input: { handoutId: string; branchId: string; userId: string; label: string; reason: string },
): Promise<void> {
  const { rows: found } = await client.query<{ id: string; invoice_id: string; invoice_line_id: string; amount_paise: string }>(
    `SELECT id, invoice_id, invoice_line_id, amount_paise FROM kit_handout_charge
      WHERE kit_handout_id = $1 AND state = 'billed' FOR UPDATE`,
    [input.handoutId],
  );
  const charge = found[0];
  if (!charge) return;
  const amount = Number(charge.amount_paise);

  const { rows: invoices } = await client.query<{
    number: string;
    status: string;
    gross_paise: string;
    concession_paise: string;
    net_paise: string;
    paid_paise: string;
  }>(
    'SELECT number, status, gross_paise, concession_paise, net_paise, paid_paise FROM invoice WHERE id = $1 FOR UPDATE',
    [charge.invoice_id],
  );
  const invoice = invoices[0] as NonNullable<(typeof invoices)[number]>;
  const { rows: money } = await client.query<{ status: string; n: string; paise: string }>(
    `SELECT status, count(*) AS n, coalesce(sum(amount_paise), 0) AS paise FROM payment
      WHERE invoice_id = $1 AND status IN ('succeeded', 'pending') GROUP BY status`,
    [charge.invoice_id],
  );
  const paid = money.find((m) => m.status === 'succeeded');
  if (paid) {
    throw new ConflictException(
      `Paid already: refund it through fees first. ${inr(Number(paid.paise))} has been paid against invoice ${invoice.number}, ` +
        'so this hand-out cannot be undone.',
    );
  }
  if (money.some((m) => m.status === 'pending')) {
    throw new ConflictException(
      `A payment against invoice ${invoice.number} is in progress, so this hand-out cannot be undone yet. Try again once it has finished.`,
    );
  }

  const before = { number: invoice.number, status: invoice.status, netPaise: Number(invoice.net_paise) };
  if (invoice.status === 'void') {
    await markCancelled(client, charge.id, input, false);
  } else {
    const { rows: others } = await client.query<{ n: string }>(
      'SELECT count(*) AS n FROM invoice_line WHERE invoice_id = $1 AND id <> $2',
      [charge.invoice_id, charge.invoice_line_id],
    );
    if (Number(others[0]?.n ?? 0) === 0) {
      await client.query(`UPDATE invoice SET status = 'void', void_reason = $2 WHERE id = $1`, [
        charge.invoice_id,
        `Kit hand-out undone: ${input.reason}`.slice(0, 500),
      ]);
      await markCancelled(client, charge.id, input, false);
    } else {
      if (Number(invoice.concession_paise) > Number(invoice.gross_paise) - amount) {
        throw new ConflictException(
          `Invoice ${invoice.number} carries a concession larger than what would be left on it, so this hand-out cannot be undone. ` +
            'Take the concession off through fees first.',
        );
      }
      await markCancelled(client, charge.id, input, true);
      await client.query('DELETE FROM invoice_line WHERE id = $1', [charge.invoice_line_id]);
    }
  }

  const { rows: now } = await client.query<{ status: string; net_paise: string }>(
    'SELECT status, net_paise FROM invoice WHERE id = $1',
    [charge.invoice_id],
  );
  const after = { number: invoice.number, status: now[0]?.status, netPaise: Number(now[0]?.net_paise ?? 0) };
  audit({
    action: 'fees.kit_charge_cancelled',
    entityType: 'invoice',
    entityId: charge.invoice_id,
    branchId: input.branchId,
    summary:
      after.status === 'void'
        ? `Invoice ${invoice.number} voided: the kit hand-out it billed (${inr(amount)}) was undone`
        : `${inr(amount)} taken off invoice ${invoice.number}: the kit hand-out it billed was undone`,
    reason: input.reason,
    before,
    after: { ...after, removedPaise: amount, kitHandoutId: input.handoutId },
  });
}

async function markCancelled(
  client: PoolClient,
  chargeId: string,
  input: { userId: string; label: string },
  dropLine: boolean,
): Promise<void> {
  await client.query(
    `UPDATE kit_handout_charge
        SET state = 'cancelled', cancelled_at = now(), cancelled_by = $2, cancelled_by_label = $3,
            invoice_line_id = CASE WHEN $4::boolean THEN NULL ELSE invoice_line_id END
      WHERE id = $1`,
    [chargeId, input.userId, input.label, dropLine],
  );
}
