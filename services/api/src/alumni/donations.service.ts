import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { PermissionService } from '../authz/permission.service';
import { DatabaseService } from '../database/database.service';
import { actorLabel, CAMPUS, CampusReach, clean, isUniqueViolation } from '../facilities/facilities.shared';
import { rupees } from '../finance/finance.service';
import { PaymentsService } from '../payments/payments.service';
import { RazorpayError, RazorpayUnavailableError } from '../payments/razorpay';
import { receiptDonationWithin, refundDonationWithin } from './donation-receipts';
import {
  financialYearOf,
  form10bdMode,
  form10bdType,
  isValidPan,
  maskPan,
  needsPan,
  normalisePan,
  PAN_REQUIRED_ABOVE_PAISE,
  todayInIndia,
} from './tax-80g';
import type {
  CampaignList,
  CampaignView,
  CloseCampaign,
  CreateCampaign,
  DonationCheckout,
  DonationListQuery,
  DonationPage,
  DonationsCampusQuery,
  DonationsOverview,
  DonationView,
  Form10bdExport,
  Form10bdRow,
  ReceiptView,
  RecordDonation,
  RefundDonation,
  RegistrationAnswer,
  SetRegistration,
  StartDonationCheckout,
} from './donations.dto';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^\+?[0-9]{10,15}$/;

interface DonationRow {
  id: string;
  branch_id: string;
  campaign_id: string | null;
  campaign_name: string | null;
  alumnus_id: string | null;
  batch_year: number | null;
  donor_name: string;
  donor_pan: string | null;
  amount_paise: string;
  mode: DonationView['mode'];
  wants_80g: boolean;
  status: DonationView['status'];
  received_on: string | null;
  refund_note: string | null;
  created_at: Date;
  receipt: ReceiptRow | null;
}

interface ReceiptRow {
  id: string;
  number: string;
  financial_year: string;
  issued_on: string;
  donor_name: string;
  donor_address: string | null;
  donor_pan_masked: string | null;
  amount_paise: number;
  amount_words: string;
  mode: DonationView['mode'];
  instrument_ref: string | null;
  campaign_name: string | null;
  donation_type: ReceiptView['donationType'];
  eligible_80g: boolean;
  not_eligible_reason: string | null;
  trust_name: string | null;
  trust_pan: string | null;
  registration_no: string | null;
  registration_valid_from: string | null;
  registration_valid_until: string | null;
  status: 'issued' | 'cancelled';
  cancel_note: string | null;
  cancelled_at: string | null;
}

const RECEIPT_JSON = `
  (SELECT jsonb_build_object(
      'id', r.id, 'number', r.number, 'financial_year', r.financial_year,
      'issued_on', to_char(r.issued_on, 'YYYY-MM-DD'), 'donor_name', r.donor_name,
      'donor_address', r.donor_address, 'donor_pan_masked', r.donor_pan_masked,
      'amount_paise', r.amount_paise, 'amount_words', r.amount_words, 'mode', r.mode,
      'instrument_ref', r.instrument_ref, 'campaign_name', r.campaign_name,
      'donation_type', r.donation_type, 'eligible_80g', r.eligible_80g,
      'not_eligible_reason', r.not_eligible_reason, 'trust_name', r.trust_name, 'trust_pan', r.trust_pan,
      'registration_no', r.registration_no,
      'registration_valid_from', to_char(r.registration_valid_from, 'YYYY-MM-DD'),
      'registration_valid_until', to_char(r.registration_valid_until, 'YYYY-MM-DD'),
      'status', r.status, 'cancel_note', r.cancel_note, 'cancelled_at', r.cancelled_at)
     FROM donation_receipt r WHERE r.tenant_id = d.tenant_id AND r.donation_id = d.id)`;

const DONATION_SELECT = `
  SELECT d.id, d.branch_id, d.campaign_id, c.name AS campaign_name, d.alumnus_id, a.batch_year,
         d.donor_name, d.donor_pan, d.amount_paise, d.mode, d.wants_80g, d.status,
         to_char(d.received_on, 'YYYY-MM-DD') AS received_on, d.refund_note, d.created_at,
         ${RECEIPT_JSON} AS receipt
    FROM donation d
    LEFT JOIN donation_campaign c ON c.tenant_id = d.tenant_id AND c.id = d.campaign_id
    LEFT JOIN alumnus a ON a.tenant_id = d.tenant_id AND a.id = d.alumnus_id`;

/**
 * Donations to the school (S4-API-10): campaigns, donations, 80G receipts and
 * the Form 10BD export.
 *
 * **The money is the school's from the first rupee.** Online donations are
 * paid through the payment row and webhook fees use, to the school's own
 * Route linked account, with no platform leg - funds never rest with the
 * platform and no ADR gives it a commission on a gift. Money received by hand
 * is recorded and receipted at once.
 *
 * **A receipt is issued with the money, in the same transaction**, numbered
 * from a gap-free series per campus and financial year (donation-receipts.ts).
 * The 80G rules are in tax-80g.ts: cash above Rs 2,000 is never 80G and the
 * receipt says so; above the PAN threshold an 80G donation is refused until a
 * PAN is given; a refund cancels the receipt with a note and keeps its number.
 *
 * **A PAN is whole for finance only.** Every answer masks it unless the caller
 * also holds invoicing_payments R through a grant with no scope; receipts and
 * the audit trail always mask it. `donations` is a money module, so every
 * route needs a grant with no scope, and a parent reaches none of it.
 */
@Injectable()
export class DonationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly reach: CampusReach,
    private readonly permissions: PermissionService,
    private readonly payments: PaymentsService,
  ) {}

  /** The school's finance permission: invoicing_payments R through a grant with no scope. */
  async seesWholePan(tenantId: string, userId: string): Promise<boolean> {
    return this.permissions.isAllowed({
      tenantId,
      userId,
      module: 'invoicing_payments',
      level: 'R',
      unscoped: true,
    });
  }

  // ------------------------------------------------------------ overview

  async overview(tenantId: string, userId: string, query: DonationsCampusQuery): Promise<DonationsOverview> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    const today = todayInIndia();
    const fy = financialYearOf(today);
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<Record<string, string | boolean>>(
        `SELECT
           (SELECT coalesce(sum(d.amount_paise), 0) FROM donation d WHERE ${CAMPUS('d')}
               AND d.status = 'received' AND d.received_on >= $4::date) AS raised,
           (SELECT count(DISTINCT lower(d.donor_name)) FROM donation d WHERE ${CAMPUS('d')}
               AND d.status = 'received' AND d.received_on >= $4::date) AS donors,
           (SELECT count(*) FROM donation_campaign c WHERE ${CAMPUS('c')} AND c.status = 'open') AS open_campaigns,
           (SELECT count(*) FROM donation d WHERE ${CAMPUS('d')} AND d.status = 'pending') AS pending,
           (SELECT count(*) FROM donation_receipt r WHERE ${CAMPUS('r')} AND r.financial_year = $5
               AND r.eligible_80g AND r.status = 'issued') AS receipts_80g,
           EXISTS (SELECT 1 FROM donation_registration g
                    WHERE $6::date BETWEEN g.valid_from AND g.valid_until) AS registration_valid`,
        [reach.everyone, reach.branchIds, query.branchId ?? null, `${fy.slice(0, 4)}-04-01`, fy, today],
      );
      const r = rows[0] as Record<string, string | boolean>;
      return {
        financialYear: fy,
        raisedThisYearPaise: Number(r.raised),
        donorsThisYear: Number(r.donors),
        openCampaigns: Number(r.open_campaigns),
        pending: Number(r.pending),
        receipts80g: Number(r.receipts_80g),
        registrationValid: r.registration_valid === true,
      };
    });
  }

  // -------------------------------------------------------- registration

  async registration(tenantId: string, userId: string): Promise<RegistrationAnswer> {
    return this.db.withTenant(tenantId, async (client) => ({ registration: await this.readRegistration(client) }));
  }

  async setRegistration(tenantId: string, userId: string, body: SetRegistration): Promise<RegistrationAnswer> {
    const pan = normalisePan(body.trustPan);
    if (!pan || !isValidPan(pan)) throw new BadRequestException('The trust’s PAN is not a valid PAN.');
    const registrationNo = body.registrationNo.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9/().-]{5,49}$/.test(registrationNo)) {
      throw new BadRequestException('That is not a registration number the receipt can print.');
    }
    if (body.validUntil < body.validFrom) throw new BadRequestException('The registration ends before it starts.');
    const label = actorLabel();
    return this.db.mutate(async (client, audit) => {
      const before = await this.readRegistration(client);
      await client.query(
        `INSERT INTO donation_registration
           (tenant_id, trust_name, trust_pan, trust_address, registration_no, valid_from, valid_until, updated_by_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (tenant_id) DO UPDATE
           SET trust_name = EXCLUDED.trust_name, trust_pan = EXCLUDED.trust_pan,
               trust_address = EXCLUDED.trust_address, registration_no = EXCLUDED.registration_no,
               valid_from = EXCLUDED.valid_from, valid_until = EXCLUDED.valid_until,
               updated_by_label = EXCLUDED.updated_by_label`,
        [tenantId, body.trustName.trim(), pan, clean(body.trustAddress), registrationNo, body.validFrom, body.validUntil, label],
      );
      const after = await this.readRegistration(client);
      audit({
        action: 'donations.registration_recorded',
        entityType: 'donation_registration',
        summary: `80G registration ${registrationNo}, valid ${body.validFrom} to ${body.validUntil}`,
        before,
        after,
      });
      return { registration: after };
    });
  }

  /** The trust's PAN is printed on every receipt it issues, so it is not masked: it is the school's, not a person's. */
  private async readRegistration(client: PoolClient): Promise<RegistrationAnswer['registration']> {
    const { rows } = await client.query<{
      trust_name: string;
      trust_pan: string;
      trust_address: string | null;
      registration_no: string;
      valid_from: string;
      valid_until: string;
      valid_now: boolean;
    }>(
      `SELECT trust_name, trust_pan, trust_address, registration_no,
              to_char(valid_from, 'YYYY-MM-DD') AS valid_from, to_char(valid_until, 'YYYY-MM-DD') AS valid_until,
              $1::date BETWEEN valid_from AND valid_until AS valid_now
         FROM donation_registration`,
      [todayInIndia()],
    );
    const r = rows[0];
    if (!r) return null;
    return {
      trustName: r.trust_name,
      trustPan: r.trust_pan,
      trustAddress: r.trust_address,
      registrationNo: r.registration_no,
      validFrom: r.valid_from,
      validUntil: r.valid_until,
      currentlyValid: r.valid_now,
    };
  }

  // ----------------------------------------------------------- campaigns

  async campaigns(tenantId: string, userId: string, query: DonationsCampusQuery): Promise<CampaignList> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<CampaignRow>(
        `${CAMPAIGN_SELECT} WHERE ${CAMPUS('c')}
          ORDER BY (c.status = 'closed'), c.starts_on DESC, lower(c.name), c.id`,
        [reach.everyone, reach.branchIds, query.branchId ?? null],
      );
      return { items: rows.map(campaignOf) };
    });
  }

  async createCampaign(tenantId: string, userId: string, body: CreateCampaign): Promise<CampaignView> {
    const name = body.name.trim();
    if (!name) throw new BadRequestException('A campaign needs a name.');
    if (body.endsOn && body.endsOn < body.startsOn) throw new BadRequestException('The campaign ends before it starts.');
    await this.reach.mayWriteAt(tenantId, userId, body.branchId, 'campus');
    const label = actorLabel();
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO donation_campaign
             (tenant_id, branch_id, name, purpose, goal_paise, starts_on, ends_on, donation_type, created_by_label)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [
            tenantId,
            body.branchId,
            name,
            clean(body.purpose),
            body.goalPaise ?? null,
            body.startsOn,
            body.endsOn ?? null,
            body.donationType ?? 'others',
            label,
          ],
        );
        const view = await this.campaignById(client, (rows[0] as { id: string }).id);
        audit({
          action: 'donations.campaign_created',
          entityType: 'donation_campaign',
          entityId: view.id,
          branchId: view.branchId,
          summary: view.goalPaise
            ? `Campaign "${view.name}" opened, goal ${rupees(view.goalPaise)}`
            : `Campaign "${view.name}" opened`,
          after: { goalPaise: view.goalPaise, startsOn: view.startsOn, endsOn: view.endsOn, donationType: view.donationType },
        });
        return view;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'donation_campaign_name_unique')) {
        throw new ConflictException('This campus already has a campaign with that name.');
      }
      throw error;
    }
  }

  async closeCampaign(tenantId: string, userId: string, campaignId: string, body: CloseCampaign): Promise<CampaignView> {
    const branchId = await this.campaignBranch(tenantId, campaignId);
    await this.reach.mayWriteAt(tenantId, userId, branchId, 'campus');
    const label = actorLabel();
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ status: string }>(
        'SELECT status FROM donation_campaign WHERE id = $1 FOR UPDATE',
        [campaignId],
      );
      if (rows[0]?.status === 'closed') throw new ConflictException('This campaign is already closed.');
      await client.query(
        `UPDATE donation_campaign SET status = 'closed', closed_at = now(), closed_by_label = $2 WHERE id = $1`,
        [campaignId, label],
      );
      const view = await this.campaignById(client, campaignId);
      audit({
        action: 'donations.campaign_closed',
        entityType: 'donation_campaign',
        entityId: campaignId,
        branchId: view.branchId,
        summary: `Campaign "${view.name}" closed at ${rupees(view.raisedPaise)} raised`,
        reason: clean(body.note) ?? undefined,
        before: { status: 'open' },
        after: { status: 'closed', raisedPaise: view.raisedPaise, donors: view.donors },
      });
      return view;
    });
  }

  // ----------------------------------------------------------- donations

  async list(tenantId: string, userId: string, query: DonationListQuery): Promise<DonationPage> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    const whole = await this.seesWholePan(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const where = `${CAMPUS('d')}
        AND ($4::uuid IS NULL OR d.campaign_id = $4::uuid)
        AND ($5::text IS NULL OR d.status = $5::text)`;
      const args = [reach.everyone, reach.branchIds, query.branchId ?? null, query.campaignId ?? null, query.status ?? null];
      const { rows: total } = await client.query<{ n: string }>(`SELECT count(*) AS n FROM donation d WHERE ${where}`, args);
      const { rows } = await client.query<DonationRow>(
        `${DONATION_SELECT} WHERE ${where} ORDER BY d.created_at DESC, d.id LIMIT $6`,
        [...args, query.pageSize ?? 50],
      );
      return { items: rows.map((r) => donationOf(r, whole)), total: Number(total[0]?.n ?? 0) };
    });
  }

  async get(tenantId: string, userId: string, donationId: string): Promise<DonationView> {
    const reach = await this.reach.of(tenantId, userId, 'campus');
    const whole = await this.seesWholePan(tenantId, userId);
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<DonationRow>(`${DONATION_SELECT} WHERE d.id = $1`, [donationId]);
      return rows[0];
    });
    // A donation at a campus the caller does not reach reads as absent.
    if (!row || !(reach.everyone || reach.branchIds.includes(row.branch_id))) {
      throw new NotFoundException('No such donation.');
    }
    return donationOf(row, whole);
  }

  /** Money the school received by hand: recorded and receipted in one transaction. */
  async record(tenantId: string, userId: string, body: RecordDonation): Promise<DonationView> {
    const receivedOn = body.receivedOn ?? todayInIndia();
    if (receivedOn > todayInIndia()) throw new BadRequestException('A donation is recorded once it has been received.');
    if (body.mode !== 'cash' && !clean(body.instrumentRef)) {
      throw new BadRequestException('A cheque or bank transfer needs its cheque number or bank reference.');
    }
    const donor = this.donorOf(body, body.mode);
    const branchId = await this.branchFor(tenantId, body);
    await this.reach.mayWriteAt(tenantId, userId, branchId, 'campus');
    const label = actorLabel();
    const whole = await this.seesWholePan(tenantId, userId);

    const existing = await this.byKey(tenantId, body.idempotencyKey);
    if (existing) return this.replayed(existing, donor, branchId, body.mode, whole);

    try {
      const id = await this.db.mutate(async (client, audit) => {
        await this.assertCampaignOpen(client, body.campaignId);
        const id = await this.insertDonation(client, {
          tenantId,
          branchId,
          body,
          donor,
          mode: body.mode,
          status: 'received',
          receivedOn,
          instrumentRef: clean(body.instrumentRef),
          label,
        });
        audit({
          action: 'donation.received',
          entityType: 'donation',
          entityId: id,
          branchId,
          summary: `${rupees(body.amountPaise)} received from ${donor.name} by ${body.mode.replace('_', ' ')}`,
          after: {
            amountPaise: body.amountPaise,
            mode: body.mode,
            campaignId: body.campaignId ?? null,
            wants80g: donor.wants80g,
            donorPan: maskPan(donor.pan),
          },
        });
        await receiptDonationWithin(client, audit, id, label);
        return id;
      });
      return this.get(tenantId, userId, id);
    } catch (error) {
      if (isUniqueViolation(error, 'donation_idempotency_unique')) {
        const again = await this.byKey(tenantId, body.idempotencyKey);
        if (again) return this.replayed(again, donor, branchId, body.mode, whole);
      }
      throw error;
    }
  }

  /**
   * An online donation: a pending donation and payment row first, then the
   * aggregator's order with no transaction open (S2-PAY-06), to the school's
   * own linked account. The receipt is issued when the signed webhook says the
   * money arrived - never because a browser says so.
   */
  async checkout(tenantId: string, userId: string, body: StartDonationCheckout): Promise<DonationCheckout> {
    const donor = this.donorOf(body, 'online');
    const branchId = await this.branchFor(tenantId, body);
    await this.reach.mayWriteAt(tenantId, userId, branchId, 'campus');
    const label = actorLabel();

    const existing = await this.byKey(tenantId, body.idempotencyKey);
    if (existing) {
      throw new ConflictException(
        existing.status === 'pending'
          ? 'This checkout was already opened. Check whether the donor paid before opening another.'
          : `This checkout was already used and is ${existing.status}.`,
      );
    }

    let opened: { donationId: string; paymentId: string; destination: { linkedAccount: string } };
    try {
      opened = await this.db.mutate(async (client, audit) => {
        await this.assertCampaignOpen(client, body.campaignId);
        const donationId = await this.insertDonation(client, {
          tenantId,
          branchId,
          body,
          donor,
          mode: 'online',
          status: 'pending',
          receivedOn: null,
          instrumentRef: null,
          label,
        });
        // No linked account, no collecting (ADR-0007): refused before an order exists.
        const { paymentId, destination } = await this.payments.openForDonation(client, {
          donationId,
          branchId,
          amountPaise: body.amountPaise,
        });
        audit({
          action: 'donation.checkout_opened',
          entityType: 'donation',
          entityId: donationId,
          branchId,
          summary: `${rupees(body.amountPaise)} from ${donor.name}, asking the aggregator`,
          after: {
            amountPaise: body.amountPaise,
            paymentId,
            transferTo: destination.linkedAccount,
            platformLegPaise: 0,
            wants80g: donor.wants80g,
            donorPan: maskPan(donor.pan),
          },
        });
        return { donationId, paymentId, destination };
      });
    } catch (error) {
      if (isUniqueViolation(error, 'donation_idempotency_unique')) {
        throw new ConflictException('This checkout was already opened.');
      }
      throw error;
    }

    const order = await this.payments.placeOrder({
      paymentId: opened.paymentId,
      branchId,
      amountPaise: body.amountPaise,
      receipt: `DON/${opened.donationId.slice(0, 8)}`,
      destination: opened.destination,
      notes: { donation: opened.donationId, purpose: 'donation' },
      summary: `${rupees(body.amountPaise)} donation from ${donor.name}`,
      after: { donationId: opened.donationId },
    });
    const donation = await this.get(tenantId, userId, opened.donationId);
    return {
      donation,
      paymentId: order.paymentId,
      orderId: order.orderId,
      amountPaise: order.amountPaise,
      currency: order.currency,
      keyId: order.keyId,
    };
  }

  /**
   * Gives a donation back and cancels its receipt with the note, keeping the
   * receipt's number in the register. Online: the aggregator refunds from the
   * school's linked account first, and nothing here says money went back
   * until it has. By hand: the school says it returned the money.
   */
  async refund(tenantId: string, userId: string, donationId: string, body: RefundDonation): Promise<DonationView> {
    const note = body.note.trim();
    if (note.length < 5) throw new BadRequestException('Say why it is being refunded: the cancelled receipt prints it.');
    const target = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM donation WHERE id = $1', [donationId]);
      return rows[0];
    });
    if (!target) throw new NotFoundException('No such donation.');
    await this.reach.mayWriteAt(tenantId, userId, target.branch_id, 'campus');
    const label = actorLabel();

    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ status: string; mode: string; payment_id: string | null }>(
        `SELECT d.status, d.mode,
                (SELECT p.id FROM payment p WHERE p.tenant_id = d.tenant_id AND p.donation_id = d.id) AS payment_id
           FROM donation d WHERE d.id = $1 FOR UPDATE`,
        [donationId],
      );
      const row = rows[0] as { status: string; mode: string; payment_id: string | null };
      if (row.status === 'refunded') throw new ConflictException('This donation was already refunded.');
      if (row.status !== 'received') {
        throw new ConflictException(`This donation is ${row.status}: there is no money to give back.`);
      }
      if (row.mode === 'online') {
        if (!row.payment_id) throw new UnprocessableEntityException('This online donation has no payment on record.');
        try {
          await this.payments.refundWithin(client, audit, row.payment_id, { reason: 'donation refunded', donation: donationId });
        } catch (error) {
          // Nothing here says money went back until the aggregator agrees: the transaction rolls back.
          if (error instanceof RazorpayError || error instanceof RazorpayUnavailableError) {
            throw new BadGatewayException(
              'The payment aggregator did not make the refund, so nothing was refunded and the receipt stands. Try again.',
            );
          }
          throw error;
        }
      }
      await refundDonationWithin(client, audit, donationId, {
        note: row.mode === 'online' ? note : `${note} (returned by the school by hand)`,
        by: label,
      });
    });
    return this.get(tenantId, userId, donationId);
  }

  async receipt(tenantId: string, userId: string, donationId: string): Promise<ReceiptView> {
    const donation = await this.get(tenantId, userId, donationId);
    if (!donation.receipt) throw new NotFoundException('This donation has no receipt: it has not been received.');
    return donation.receipt;
  }

  // ---------------------------------------------------------- Form 10BD

  /**
   * The annual statement of donations, as data and CSV: one row per donor,
   * donation type and mode, of the 80G receipts in force for the year. The
   * school files it on the income tax portal; this does not file anything.
   * It carries whole PANs, so it is for the finance permission alone.
   */
  async form10bd(tenantId: string, userId: string, financialYear: string): Promise<Form10bdExport> {
    if (!(await this.seesWholePan(tenantId, userId))) {
      throw new ForbiddenException('Form 10BD carries donors’ PANs, so it needs the finance permission.');
    }
    const [from, to] = [Number(financialYear.slice(0, 4)), Number(financialYear.slice(5, 7))];
    if ((from + 1) % 100 !== to) throw new BadRequestException('A financial year is written like 2026-27.');
    const reach = await this.reach.of(tenantId, userId, 'campus');
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        donor_pan: string | null;
        donor_name: string;
        donor_address: string | null;
        donation_type: string;
        mode: string;
        registration_no: string;
        registration_valid_from: string;
        amount: string;
        numbers: string[];
      }>(
        `SELECT d.donor_pan, r.donor_name, max(r.donor_address) AS donor_address, r.donation_type, r.mode,
                r.registration_no, to_char(r.registration_valid_from, 'YYYY-MM-DD') AS registration_valid_from,
                sum(r.amount_paise) AS amount, array_agg(r.number ORDER BY r.number) AS numbers
           FROM donation_receipt r JOIN donation d ON d.tenant_id = r.tenant_id AND d.id = r.donation_id
          WHERE ${CAMPUS('r')} AND r.financial_year = $4 AND r.eligible_80g AND r.status = 'issued'
          GROUP BY d.donor_pan, r.donor_name, r.donation_type, r.mode, r.registration_no, r.registration_valid_from
          ORDER BY lower(r.donor_name), r.donation_type, r.mode`,
        [reach.everyone, reach.branchIds, null, financialYear],
      );
      const { rows: excluded } = await client.query<{ n: string }>(
        `SELECT count(*) AS n FROM donation_receipt r
          WHERE ${CAMPUS('r')} AND r.financial_year = $4 AND NOT (r.eligible_80g AND r.status = 'issued')`,
        [reach.everyone, reach.branchIds, null, financialYear],
      );
      const out: Form10bdRow[] = rows.map((r, i) => {
        const paise = Number(r.amount);
        return {
          serial: i + 1,
          idCode: r.donor_pan ? 'Permanent Account Number' : 'Not on record',
          uniqueIdentificationNumber: r.donor_pan,
          sectionCode: 'Section 80G',
          registrationNo: r.registration_no,
          registrationValidFrom: r.registration_valid_from,
          donorName: r.donor_name,
          donorAddress: r.donor_address,
          donationType: form10bdType(r.donation_type),
          modeOfReceipt: form10bdMode(r.mode),
          amountPaise: paise,
          amountRupees: (paise / 100).toFixed(2),
          receiptNumbers: r.numbers,
        };
      });
      return {
        financialYear,
        rows: out,
        receiptCount: out.reduce((n, r) => n + r.receiptNumbers.length, 0),
        excluded: Number(excluded[0]?.n ?? 0),
      };
    });
  }

  /** The export as CSV, in Form 10BD's column order. Audited: whole PANs left the system. */
  async form10bdCsv(tenantId: string, userId: string, financialYear: string): Promise<string> {
    const data = await this.form10bd(tenantId, userId, financialYear);
    const head = [
      'Sr. No.',
      'Pre Acknowledgement Number',
      'ID Code',
      'Unique Identification Number',
      'Section Code',
      'Unique Registration Number (URN)',
      'Date of Issuance of Unique Registration Number',
      'Name of donor',
      'Address of donor',
      'Donation Type',
      'Mode of receipt',
      'Amount of donation (Indian rupees)',
      'Receipt numbers',
    ];
    const cell = (value: string | number | null): string => {
      const text = value === null ? '' : String(value);
      // A leading =, +, - or @ is a formula to a spreadsheet; quote it out.
      const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
      return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
    };
    const lines = [head.map(cell).join(',')];
    for (const r of data.rows) {
      lines.push(
        [
          r.serial,
          '',
          r.idCode,
          r.uniqueIdentificationNumber,
          r.sectionCode,
          r.registrationNo,
          r.registrationValidFrom,
          r.donorName,
          r.donorAddress,
          r.donationType,
          r.modeOfReceipt,
          r.amountRupees,
          r.receiptNumbers.join(' '),
        ]
          .map(cell)
          .join(','),
      );
    }
    await this.db.mutate(async (_client, audit) => {
      audit({
        action: 'donations.form_10bd_exported',
        entityType: 'donation_receipt',
        summary: `Form 10BD data for ${financialYear}: ${data.rows.length} rows, ${data.receiptCount} receipts`,
        after: { financialYear, rows: data.rows.length, receipts: data.receiptCount },
      });
    });
    return `${lines.join('\r\n')}\r\n`;
  }

  // ---------------------------------------------------------------- inner

  /**
   * The donor, checked. A PAN is validated and kept whole in one column; an
   * 80G donation above the threshold without one is refused rather than
   * receipted without 80G behind the donor's back.
   */
  private donorOf(
    body: StartDonationCheckout | RecordDonation,
    mode: string,
  ): { name: string; email: string | null; phone: string | null; address: string | null; pan: string | null; wants80g: boolean } {
    const name = body.donorName.trim();
    if (!name) throw new BadRequestException('A donation needs the donor’s name.');
    const pan = normalisePan(body.donorPan);
    if (pan && !isValidPan(pan)) {
      throw new BadRequestException('That is not a valid PAN: five letters, four digits and a letter, like ABCPM1234F.');
    }
    const email = clean(body.donorEmail)?.toLowerCase() ?? null;
    if (email && !EMAIL.test(email)) throw new BadRequestException('That email address does not look right.');
    const phone = clean(body.donorPhone)?.replace(/[\s-]/g, '') ?? null;
    if (phone && !PHONE.test(phone)) throw new BadRequestException('A phone number is 10 to 15 digits.');
    const wants80g = body.wants80g !== false;
    if (!pan && needsPan({ wants80g, mode, amountPaise: body.amountPaise })) {
      throw new UnprocessableEntityException(
        `An 80G receipt above ${rupees(PAN_REQUIRED_ABOVE_PAISE)} needs the donor’s PAN. Give the PAN, ` +
          'or record the donation without 80G.',
      );
    }
    return { name, email, phone, address: clean(body.donorAddress), pan, wants80g };
  }

  private async branchFor(tenantId: string, body: { campaignId?: string; branchId?: string }): Promise<string> {
    if (!body.campaignId) {
      if (!body.branchId) throw new BadRequestException('Name the campaign, or the campus for the general fund.');
      return body.branchId;
    }
    const branch = await this.campaignBranch(tenantId, body.campaignId);
    if (body.branchId && body.branchId !== branch) {
      throw new BadRequestException('That campaign is at another campus.');
    }
    return branch;
  }

  private async assertCampaignOpen(client: PoolClient, campaignId: string | undefined): Promise<void> {
    if (!campaignId) return;
    const { rows } = await client.query<{ status: string }>(
      'SELECT status FROM donation_campaign WHERE id = $1 FOR SHARE',
      [campaignId],
    );
    if (rows[0]?.status !== 'open') throw new ConflictException('That campaign is closed and takes no more donations.');
  }

  private async insertDonation(
    client: PoolClient,
    input: {
      tenantId: string;
      branchId: string;
      body: StartDonationCheckout | RecordDonation;
      donor: ReturnType<DonationsService['donorOf']>;
      mode: string;
      status: 'pending' | 'received';
      receivedOn: string | null;
      instrumentRef: string | null;
      label: string;
    },
  ): Promise<string> {
    const { body, donor } = input;
    if (body.alumnusId) {
      // At the donation's own campus, the one the caller's reach was checked
      // against: an alumnus elsewhere is simply not found (S1-API-29).
      const { rows } = await client.query('SELECT 1 FROM alumnus WHERE id = $1 AND branch_id = $2', [
        body.alumnusId,
        input.branchId,
      ]);
      if (!rows[0]) throw new NotFoundException('No such alumnus.');
    }
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO donation
         (tenant_id, branch_id, campaign_id, alumnus_id, donor_name, donor_email, donor_phone, donor_address,
          donor_pan, amount_paise, mode, instrument_ref, wants_80g, status, received_on, idempotency_key,
          recorded_by_label)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING id`,
      [
        input.tenantId,
        input.branchId,
        body.campaignId ?? null,
        body.alumnusId ?? null,
        donor.name,
        donor.email,
        donor.phone,
        donor.address,
        donor.pan,
        body.amountPaise,
        input.mode,
        input.instrumentRef,
        donor.wants80g,
        input.status,
        input.receivedOn,
        body.idempotencyKey,
        input.label,
      ],
    );
    return (rows[0] as { id: string }).id;
  }

  private async byKey(
    tenantId: string,
    key: string,
  ): Promise<(DonationRow & { donor_pan: string | null }) | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<DonationRow>(`${DONATION_SELECT} WHERE d.idempotency_key = $1`, [key]);
      return rows[0] ?? null;
    });
  }

  /** The same key again: the same donation, if it is the same donation. Never a second receipt. */
  private replayed(
    row: DonationRow,
    donor: { name: string; pan: string | null },
    branchId: string,
    mode: string,
    whole: boolean,
  ): DonationView {
    if (
      row.donor_name !== donor.name ||
      row.donor_pan !== donor.pan ||
      row.branch_id !== branchId ||
      row.mode !== mode
    ) {
      throw new ConflictException('That key was already used for a different donation.');
    }
    return donationOf(row, whole);
  }

  private async campaignBranch(tenantId: string, campaignId: string): Promise<string> {
    const branch = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM donation_campaign WHERE id = $1', [
        campaignId,
      ]);
      return rows[0]?.branch_id;
    });
    if (!branch) throw new NotFoundException('No such campaign.');
    return branch;
  }

  private async campaignById(client: PoolClient, id: string): Promise<CampaignView> {
    const { rows } = await client.query<CampaignRow>(`${CAMPAIGN_SELECT} WHERE c.id = $1`, [id]);
    if (!rows[0]) throw new NotFoundException('No such campaign.');
    return campaignOf(rows[0]);
  }
}

interface CampaignRow {
  id: string;
  branch_id: string;
  name: string;
  purpose: string | null;
  goal_paise: string | null;
  raised: string;
  donors: string;
  starts_on: string;
  ends_on: string | null;
  donation_type: CampaignView['donationType'];
  status: 'open' | 'closed';
}

const CAMPAIGN_SELECT = `
  SELECT c.id, c.branch_id, c.name, c.purpose, c.goal_paise,
         (SELECT coalesce(sum(d.amount_paise), 0) FROM donation d
           WHERE d.tenant_id = c.tenant_id AND d.campaign_id = c.id AND d.status = 'received') AS raised,
         (SELECT count(DISTINCT lower(d.donor_name)) FROM donation d
           WHERE d.tenant_id = c.tenant_id AND d.campaign_id = c.id AND d.status = 'received') AS donors,
         to_char(c.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(c.ends_on, 'YYYY-MM-DD') AS ends_on,
         c.donation_type, c.status
    FROM donation_campaign c`;

function campaignOf(r: CampaignRow): CampaignView {
  return {
    id: r.id,
    branchId: r.branch_id,
    name: r.name,
    purpose: r.purpose,
    goalPaise: r.goal_paise === null ? null : Number(r.goal_paise),
    raisedPaise: Number(r.raised),
    donors: Number(r.donors),
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    donationType: r.donation_type,
    status: r.status,
  };
}

function receiptOf(r: ReceiptRow): ReceiptView {
  return {
    id: r.id,
    number: r.number,
    financialYear: r.financial_year,
    issuedOn: r.issued_on,
    donorName: r.donor_name,
    donorAddress: r.donor_address,
    donorPan: r.donor_pan_masked,
    amountPaise: Number(r.amount_paise),
    amountInWords: r.amount_words,
    mode: r.mode,
    instrumentRef: r.instrument_ref,
    campaignName: r.campaign_name,
    donationType: r.donation_type,
    eligible80g: r.eligible_80g,
    notEligibleReason: r.not_eligible_reason,
    trustName: r.trust_name,
    trustPan: r.trust_pan,
    registrationNo: r.registration_no,
    registrationValidFrom: r.registration_valid_from,
    registrationValidUntil: r.registration_valid_until,
    status: r.status,
    cancelNote: r.cancel_note,
    cancelledAt: r.cancelled_at,
  };
}

function donationOf(r: DonationRow, wholePan: boolean): DonationView {
  return {
    id: r.id,
    branchId: r.branch_id,
    campaignId: r.campaign_id,
    campaignName: r.campaign_name,
    alumnusId: r.alumnus_id,
    batchYear: r.batch_year,
    donorName: r.donor_name,
    donorPan: wholePan ? r.donor_pan : maskPan(r.donor_pan),
    panMasked: !wholePan && r.donor_pan !== null,
    amountPaise: Number(r.amount_paise),
    mode: r.mode,
    wants80g: r.wants_80g,
    status: r.status,
    receivedOn: r.received_on,
    refundNote: r.refund_note,
    createdAt: r.created_at.toISOString(),
    receipt: r.receipt ? receiptOf(r.receipt) : null,
  };
}
