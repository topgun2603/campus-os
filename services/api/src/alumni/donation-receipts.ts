import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { rupees } from '../finance/finance.service';
import { amountInWords, eligibility, financialYearOf, maskPan, todayInIndia } from './tax-80g';
import type { Registration } from './tax-80g';

/**
 * Receipting and un-receipting a donation, inside a caller's transaction
 * (S4-API-10).
 *
 * Plain functions rather than a service, because two modules call them: the
 * donations service, for money received by hand, and the payments service,
 * for a capture or a refund the aggregator's webhook reports. Neither may
 * depend on the other, and a receipt has to be issued in the same
 * transaction as the money it acknowledges - the capture and its receipt are
 * one fact, committed together or not at all.
 */

interface DonationRow {
  id: string;
  branch_id: string;
  status: string;
  donor_name: string;
  donor_address: string | null;
  donor_pan: string | null;
  amount_paise: string;
  mode: string;
  instrument_ref: string | null;
  wants_80g: boolean;
  received_on: string | null;
  campaign_name: string | null;
  donation_type: string | null;
}

/**
 * Marks a donation received and issues its receipt, numbered from the
 * campus's gap-free series for the financial year it was received in.
 *
 * Idempotent: a donation that already has a receipt is answered with it.
 * Two webhooks for one capture cannot make two receipts - the payment row is
 * locked by the caller and the replay stops there, and the receipt is unique
 * per donation besides.
 *
 * The number comes from a counter row taken with UPDATE, which holds it for
 * the rest of the transaction: a second receipt waits, and a transaction
 * that fails afterwards gives its number back to the next one rather than
 * leaving a hole.
 */
export async function receiptDonationWithin(
  client: PoolClient,
  audit: AuditRecorder,
  donationId: string,
  issuedBy: string,
): Promise<{ receiptId: string; number: string; issued: boolean }> {
  const { rows } = await client.query<DonationRow>(
    `SELECT d.id, d.branch_id, d.status, d.donor_name, d.donor_address, d.donor_pan, d.amount_paise,
            d.mode, d.instrument_ref, d.wants_80g, to_char(d.received_on, 'YYYY-MM-DD') AS received_on,
            c.name AS campaign_name, c.donation_type
       FROM donation d
       LEFT JOIN donation_campaign c ON c.tenant_id = d.tenant_id AND c.id = d.campaign_id
      WHERE d.id = $1
      FOR UPDATE OF d`,
    [donationId],
  );
  const donation = rows[0];
  if (!donation) throw new Error(`No donation ${donationId} to receipt.`);

  const { rows: existing } = await client.query<{ id: string; number: string }>(
    'SELECT id, number FROM donation_receipt WHERE donation_id = $1',
    [donationId],
  );
  if (existing[0]) return { receiptId: existing[0].id, number: existing[0].number, issued: false };

  const receivedOn = donation.received_on ?? todayInIndia();
  if (donation.status === 'pending') {
    await client.query(`UPDATE donation SET status = 'received', received_on = $2 WHERE id = $1`, [
      donationId,
      receivedOn,
    ]);
  } else if (donation.status !== 'received') {
    throw new Error(`Donation ${donationId} is ${donation.status} and cannot be receipted.`);
  }

  const { rows: regs } = await client.query<Registration>(
    `SELECT trust_name, trust_pan, trust_address, registration_no,
            to_char(valid_from, 'YYYY-MM-DD') AS valid_from, to_char(valid_until, 'YYYY-MM-DD') AS valid_until
       FROM donation_registration`,
  );
  const registration = regs[0] ?? null;
  const amountPaise = Number(donation.amount_paise);
  const verdict = eligibility({
    wants80g: donation.wants_80g,
    mode: donation.mode,
    amountPaise,
    receivedOn,
    registration,
  });

  const financialYear = financialYearOf(receivedOn);
  await openSeries(client, donation.branch_id, financialYear);
  const { rows: taken } = await client.query<{ id: string; serial: number; prefix: string; width: number }>(
    `UPDATE donation_receipt_series
        SET next_number = next_number + 1
      WHERE branch_id = $1 AND financial_year = $2
      RETURNING id, next_number - 1 AS serial, prefix, width`,
    [donation.branch_id, financialYear],
  );
  const series = taken[0];
  if (!series) throw new Error('The receipt series could not be taken.');
  const number = `${series.prefix}/${financialYear.slice(2, 4)}${financialYear.slice(5, 7)}/${String(series.serial).padStart(series.width, '0')}`;

  const { rows: made } = await client.query<{ id: string }>(
    `INSERT INTO donation_receipt
       (tenant_id, branch_id, donation_id, series_id, serial, number, financial_year, issued_on,
        donor_name, donor_address, donor_pan_masked, amount_paise, amount_words, mode, instrument_ref,
        campaign_name, donation_type, eligible_80g, not_eligible_reason,
        trust_name, trust_pan, registration_no, registration_valid_from, registration_valid_until,
        issued_by_label)
     VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
             $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)
     RETURNING id`,
    [
      donation.branch_id,
      donationId,
      series.id,
      series.serial,
      number,
      financialYear,
      receivedOn,
      donation.donor_name,
      donation.donor_address,
      maskPan(donation.donor_pan),
      amountPaise,
      amountInWords(amountPaise),
      donation.mode,
      donation.instrument_ref,
      donation.campaign_name,
      donation.donation_type ?? 'others',
      verdict.eligible,
      verdict.reason,
      registration?.trust_name ?? null,
      registration?.trust_pan ?? null,
      registration?.registration_no ?? null,
      registration?.valid_from ?? null,
      registration?.valid_until ?? null,
      issuedBy,
    ],
  );
  const receiptId = (made[0] as { id: string }).id;

  audit({
    action: 'donation.receipt_issued',
    entityType: 'donation_receipt',
    entityId: receiptId,
    branchId: donation.branch_id,
    summary: verdict.eligible
      ? `Receipt ${number}: ${rupees(amountPaise)} from ${donation.donor_name}, eligible under 80G`
      : `Receipt ${number}: ${rupees(amountPaise)} from ${donation.donor_name}, not under 80G`,
    after: {
      donationId,
      number,
      amountPaise,
      mode: donation.mode,
      eligible80g: verdict.eligible,
      notEligibleReason: verdict.reason,
      // Never the whole PAN, here or anywhere in the trail.
      donorPan: maskPan(donation.donor_pan),
    },
  });
  return { receiptId, number, issued: true };
}

/**
 * A donation that was never paid: an online order that failed. Nothing to
 * receipt, so nothing numbered.
 */
export async function failDonationWithin(
  client: PoolClient,
  audit: AuditRecorder,
  donationId: string,
): Promise<void> {
  const { rows } = await client.query<{ branch_id: string }>(
    `UPDATE donation SET status = 'failed' WHERE id = $1 AND status = 'pending' RETURNING branch_id`,
    [donationId],
  );
  if (!rows[0]) return;
  audit({
    action: 'donation.failed',
    entityType: 'donation',
    entityId: donationId,
    branchId: rows[0].branch_id,
    summary: 'The online donation was not paid, so no receipt was issued.',
  });
}

/**
 * The money went back: the donation is refunded and its receipt cancelled
 * with the note, keeping its number in the register. Idempotent: a donation
 * already refunded is left as it is.
 */
export async function refundDonationWithin(
  client: PoolClient,
  audit: AuditRecorder,
  donationId: string,
  input: { note: string; by: string },
): Promise<{ changed: boolean; receiptNumber: string | null }> {
  const { rows } = await client.query<{ status: string; branch_id: string; amount_paise: string }>(
    'SELECT status, branch_id, amount_paise FROM donation WHERE id = $1 FOR UPDATE',
    [donationId],
  );
  const donation = rows[0];
  if (!donation || donation.status !== 'received') return { changed: false, receiptNumber: null };

  await client.query(
    `UPDATE donation
        SET status = 'refunded', refunded_at = now(), refund_note = $2, refunded_by_label = $3
      WHERE id = $1`,
    [donationId, input.note, input.by],
  );
  const { rows: cancelled } = await client.query<{ id: string; number: string }>(
    `UPDATE donation_receipt
        SET status = 'cancelled', cancelled_at = now(), cancel_note = $2, cancelled_by_label = $3
      WHERE donation_id = $1 AND status = 'issued'
      RETURNING id, number`,
    [donationId, input.note, input.by],
  );
  const receipt = cancelled[0];
  audit({
    action: 'donation.refunded',
    entityType: 'donation',
    entityId: donationId,
    branchId: donation.branch_id,
    summary: receipt
      ? `${rupees(Number(donation.amount_paise))} refunded; receipt ${receipt.number} cancelled`
      : `${rupees(Number(donation.amount_paise))} refunded`,
    reason: input.note,
    before: { status: 'received', receipt: receipt ? 'issued' : null },
    after: { status: 'refunded', receipt: receipt ? 'cancelled' : null, receiptNumber: receipt?.number ?? null },
  });
  return { changed: true, receiptNumber: receipt?.number ?? null };
}

/**
 * A campus's receipt series for a financial year, opened on its first receipt.
 *
 * The prefix is the campus code, cut to eight letters and digits so a receipt
 * number stays short. Two campuses whose codes agree that far (HYDERABAD-1,
 * HYDERABAD-2) would share it, and with it every receipt number - and the
 * second campus's first receipt, an online capture included, would fail on
 * donation_receipt_number_unique (S1-API-29). So a prefix another campus of
 * this school already uses gets the first free suffix, -2, -3, and so on.
 * A series keeps its prefix once it has numbered anything (0141).
 */
async function openSeries(client: PoolClient, branchId: string, financialYear: string): Promise<void> {
  const { rows: open } = await client.query(
    'SELECT 1 FROM donation_receipt_series WHERE branch_id = $1 AND financial_year = $2',
    [branchId, financialYear],
  );
  if (open[0]) return;

  const { rows } = await client.query<{ base: string; mine: string | null; taken: string[] }>(
    `SELECT 'DON-' || coalesce(nullif(left(regexp_replace(upper(b.code), '[^A-Z0-9]', '', 'g'), 8), ''), 'X') AS base,
            (SELECT s.prefix FROM donation_receipt_series s
              WHERE s.branch_id = b.id ORDER BY s.financial_year DESC LIMIT 1) AS mine,
            ARRAY(SELECT DISTINCT s.prefix FROM donation_receipt_series s WHERE s.branch_id <> b.id) AS taken
       FROM branch b WHERE b.id = $1`,
    [branchId],
  );
  const row = rows[0];
  if (!row) throw new Error(`No campus ${branchId} to open a receipt series for.`);
  const taken = new Set(row.taken);
  // The prefix this campus used before, if nobody else has taken it since.
  let prefix = row.mine && !taken.has(row.mine) ? row.mine : row.base;
  for (let n = 2; taken.has(prefix); n += 1) prefix = `${row.base}-${n}`;

  await client.query(
    `INSERT INTO donation_receipt_series (tenant_id, branch_id, financial_year, prefix)
     VALUES (app_current_tenant_id(), $1, $2, $3)
     ON CONFLICT (tenant_id, branch_id, financial_year) DO NOTHING`,
    [branchId, financialYear, prefix],
  );
}
