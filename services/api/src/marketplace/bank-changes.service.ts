import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { BankChange, BankChangeState, ProposeBankChange } from './marketplace.dto';

/**
 * An approved vendor changes the bank it is paid into, and two people at the
 * platform agree to it (S4-MKT-02, migration 0184). S2-PAY-13's two-person
 * rule for a school's payout account, applied to a vendor's:
 *
 *   the vendor proposes the new bank (holder, IFSC, account number - of which
 *   only the last four digits are kept). Nothing changes: every order placed
 *   meanwhile names the linked account in force, because checkout copies
 *   `vendor.route_account_id` and nothing here touches it until -
 *
 *   an operator records the Route linked account made for the new bank, and
 *
 *   a different operator approves, who is neither the proposer nor whoever
 *   recorded the account. Only then are the vendor's bank columns written,
 *   in the approval's own transaction.
 *
 * A proposal can be withdrawn by the vendor or rejected with a reason; it
 * lapses seven days after it was made; proposing again replaces the one
 * pending. The database is the floor under each rule: one pending per
 * vendor, decided once, an approval naming its proposer or its recorder is a
 * CHECK violation, and vendor_kyc_guard refuses an approved vendor's bank
 * columns changing except to what a change approved in that very
 * transaction says.
 *
 * Everything is in the platform tenant, the caller's own. Every step writes
 * audit_event in the same transaction.
 */
@Injectable()
export class BankChangesService {
  constructor(private readonly db: DatabaseService) {}

  // ---------------------------------------------------------- the vendor's side

  async propose(vendorId: string, body: ProposeBankChange, by: Actor): Promise<BankChange> {
    const last4 = body.bankAccountNumber.slice(-4);
    const id = await this.db.mutate(async (client, audit) => {
      await lapse(client, audit);
      const { rows: vendors } = await client.query<{
        display_name: string;
        kyc_state: string;
        branch_id: string;
        route_account_id: string | null;
        bank_ifsc: string | null;
        bank_account_last4: string | null;
      }>(
        `SELECT display_name, kyc_state, branch_id, route_account_id, bank_ifsc, bank_account_last4
           FROM vendor WHERE id = $1 FOR UPDATE`,
        [vendorId],
      );
      const vendor = vendors[0];
      if (!vendor) throw new NotFoundException('No such vendor.');
      if (vendor.kyc_state !== 'approved') {
        throw new ConflictException(
          `Your KYC is ${vendor.kyc_state}. While it is not approved, change the bank on the KYC form itself.`,
        );
      }
      if (vendor.bank_ifsc === body.bankIfsc && vendor.bank_account_last4 === last4) {
        throw new ConflictException('That is already the account you are paid into.');
      }

      const { rows: replaced } = await client.query<{ id: string }>(
        `UPDATE vendor_bank_change
            SET state = 'replaced', decided_by = $2, decided_by_label = $3, decided_at = now()
          WHERE vendor_id = $1 AND state = 'pending'
          RETURNING id`,
        [vendorId, by.userId, by.label],
      );
      for (const old of replaced) {
        audit({
          action: 'vendor.bank_change_replaced',
          entityType: 'vendor_bank_change',
          entityId: old.id,
          branchId: vendor.branch_id,
          summary: `${vendor.display_name}: a newer bank change replaced this one`,
          before: { state: 'pending' },
          after: { state: 'replaced' },
        });
      }

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO vendor_bank_change
           (tenant_id, branch_id, vendor_id, bank_account_holder, bank_ifsc, bank_account_last4,
            previous_route_account_id, proposed_by, proposed_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          vendor.branch_id,
          vendorId,
          body.bankAccountHolder.trim(),
          body.bankIfsc,
          last4,
          vendor.route_account_id,
          by.userId,
          by.label,
        ],
      );
      const made = rows[0];
      if (!made) throw new ConflictException('The bank change could not be recorded.');
      audit({
        action: 'vendor.bank_change_proposed',
        entityType: 'vendor_bank_change',
        entityId: made.id,
        branchId: vendor.branch_id,
        summary: `${vendor.display_name} proposed paying into a new bank account ending ${last4}`,
        before: { bankIfsc: vendor.bank_ifsc, bankAccountLast4: vendor.bank_account_last4 },
        after: { bankIfsc: body.bankIfsc, bankAccountLast4: last4, state: 'pending' },
      });
      return made.id;
    });
    return this.read(id);
  }

  async withdraw(vendorId: string, by: Actor): Promise<BankChange> {
    const id = await this.db.mutate(async (client, audit) => {
      await lapse(client, audit);
      const { rows } = await client.query<{ id: string; branch_id: string; vendor_name: string }>(
        `UPDATE vendor_bank_change c
            SET state = 'withdrawn', decided_by = $2, decided_by_label = $3, decided_at = now()
           FROM vendor v
          WHERE c.vendor_id = $1 AND c.state = 'pending' AND v.id = c.vendor_id
          RETURNING c.id, c.branch_id, v.display_name AS vendor_name`,
        [vendorId, by.userId, by.label],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('There is no bank change waiting.');
      audit({
        action: 'vendor.bank_change_withdrawn',
        entityType: 'vendor_bank_change',
        entityId: row.id,
        branchId: row.branch_id,
        summary: `${row.vendor_name} withdrew its bank change`,
        before: { state: 'pending' },
        after: { state: 'withdrawn' },
      });
      return row.id;
    });
    return this.read(id);
  }

  /** The vendor's pending change, if any; lapsed ones read as expired. */
  async pendingFor(vendorId: string): Promise<BankChange | null> {
    return this.db.withCurrentTenant(async (client) => pendingIn(client, vendorId));
  }

  // -------------------------------------------------------- the platform's side

  async list(state: BankChangeState = 'pending'): Promise<BankChange[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT ${COLUMNS} FROM vendor_bank_change c JOIN vendor v ON v.id = c.vendor_id
          WHERE ${STATE_IS} = $1
          ORDER BY c.proposed_at, c.id
          LIMIT 500`,
        [state],
      );
      return rows.map(toChange);
    });
  }

  async read(id: string): Promise<BankChange> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT ${COLUMNS} FROM vendor_bank_change c JOIN vendor v ON v.id = c.vendor_id WHERE c.id = $1`,
        [id],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such bank change.');
      return toChange(row);
    });
  }

  /** An operator records the linked account Razorpay made for the new bank. They may then not approve it. */
  async recordAccount(vendorId: string, id: string, routeAccountId: string): Promise<BankChange> {
    const me = operator();
    await this.db.mutate(async (client, audit) => {
      const change = await pendingRow(client, vendorId, id, audit);
      if (change.proposed_by === me.userId) {
        throw new ForbiddenException('You proposed this bank change, so someone else records its linked account.');
      }
      await client
        .query(
          `UPDATE vendor_bank_change
              SET route_account_id = $2, route_recorded_by = $3, route_recorded_by_label = $4
            WHERE id = $1`,
          [id, routeAccountId, me.userId, me.label],
        )
        .catch(refusal);
      audit({
        action: 'vendor.bank_change_account_recorded',
        entityType: 'vendor_bank_change',
        entityId: id,
        branchId: change.branch_id,
        summary: `${change.vendor_name}: the linked account for the new bank is ${routeAccountId}`,
        before: { routeAccountId: change.route_account_id },
        after: { routeAccountId },
      });
    });
    return this.read(id);
  }

  /**
   * The second pair of eyes. Applies the change to the vendor in the same
   * transaction - and only here, which is the only place vendor_kyc_guard lets
   * an approved vendor's bank change.
   */
  async approve(vendorId: string, id: string): Promise<BankChange> {
    const me = operator();
    await this.db.mutate(async (client, audit) => {
      const change = await pendingRow(client, vendorId, id, audit);
      if (change.proposed_by === me.userId) {
        throw new ForbiddenException('You proposed this bank change, so a different operator must approve it.');
      }
      if (change.route_recorded_by === me.userId) {
        throw new ForbiddenException(
          'You recorded the linked account for this change, so a different operator must approve it.',
        );
      }
      if (!change.route_account_id) {
        throw new UnprocessableEntityException({
          message: 'Record the linked account for the new bank before approving it.',
          code: 'linked_account_missing',
        });
      }
      const { rows: vendors } = await client.query<{ kyc_state: string; route_account_id: string | null }>(
        'SELECT kyc_state, route_account_id FROM vendor WHERE id = $1 FOR UPDATE',
        [vendorId],
      );
      const vendor = vendors[0];
      if (!vendor || !['approved', 'suspended'].includes(vendor.kyc_state)) {
        throw new ConflictException(`This vendor is ${vendor?.kyc_state ?? 'gone'}; its bank changes on its KYC form.`);
      }

      await client
        .query(
          `UPDATE vendor_bank_change
              SET state = 'approved', decided_by = $2, decided_by_label = $3, decided_at = now()
            WHERE id = $1`,
          [id, me.userId, me.label],
        )
        .catch(refusal);
      await client
        .query(
          `UPDATE vendor
              SET bank_account_holder = $2, bank_ifsc = $3, bank_account_last4 = $4, route_account_id = $5
            WHERE id = $1`,
          [vendorId, change.bank_account_holder, change.bank_ifsc, change.bank_account_last4, change.route_account_id],
        )
        .catch(refusal);

      audit({
        action: 'vendor.bank_change_approved',
        entityType: 'vendor_bank_change',
        entityId: id,
        branchId: change.branch_id,
        summary: `${change.vendor_name} is now paid into the account ending ${change.bank_account_last4}`,
        before: { routeAccountId: vendor.route_account_id, state: 'pending' },
        after: { routeAccountId: change.route_account_id, state: 'approved' },
      });
    });
    return this.read(id);
  }

  async reject(vendorId: string, id: string, reason: string): Promise<BankChange> {
    const me = operator();
    const why = reason.trim();
    if (!why) throw new UnprocessableEntityException('Rejecting a bank change needs a reason.');
    await this.db.mutate(async (client, audit) => {
      const change = await pendingRow(client, vendorId, id, audit);
      await client.query(
        `UPDATE vendor_bank_change
            SET state = 'rejected', decided_by = $2, decided_by_label = $3, decided_at = now(), reason = $4
          WHERE id = $1`,
        [id, me.userId, me.label, why],
      );
      audit({
        action: 'vendor.bank_change_rejected',
        entityType: 'vendor_bank_change',
        entityId: id,
        branchId: change.branch_id,
        summary: `${change.vendor_name}: the bank change was rejected`,
        reason: why,
        before: { state: 'pending' },
        after: { state: 'rejected' },
      });
    });
    return this.read(id);
  }
}

// ------------------------------------------------------------------ helpers

export interface Actor {
  userId: string;
  label: string;
}

const STATE_IS = `CASE WHEN c.state = 'pending' AND c.expires_at < now() THEN 'expired' ELSE c.state END`;

const COLUMNS = `c.id, c.vendor_id, v.display_name AS vendor_name, c.bank_account_holder, c.bank_ifsc,
  c.bank_account_last4, c.route_account_id, c.previous_route_account_id, ${STATE_IS} AS state,
  c.proposed_by_label, c.proposed_at, c.expires_at, c.route_recorded_by_label, c.decided_by_label,
  c.decided_at, c.reason`;

interface Row {
  id: string;
  vendor_id: string;
  vendor_name: string;
  bank_account_holder: string;
  bank_ifsc: string;
  bank_account_last4: string;
  route_account_id: string | null;
  previous_route_account_id: string | null;
  state: BankChangeState;
  proposed_by_label: string;
  proposed_at: Date;
  expires_at: Date;
  route_recorded_by_label: string | null;
  decided_by_label: string | null;
  decided_at: Date | null;
  reason: string | null;
}

function toChange(row: Row): BankChange {
  return {
    id: row.id,
    vendorId: row.vendor_id,
    vendorName: row.vendor_name,
    bankAccountHolder: row.bank_account_holder,
    bankIfsc: row.bank_ifsc,
    bankAccountLast4: row.bank_account_last4,
    routeAccountId: row.route_account_id,
    previousRouteAccountId: row.previous_route_account_id,
    state: row.state,
    proposedByLabel: row.proposed_by_label,
    proposedAt: row.proposed_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    routeRecordedByLabel: row.route_recorded_by_label,
    decidedByLabel: row.decided_by_label,
    decidedAt: row.decided_at?.toISOString() ?? null,
    reason: row.reason,
  };
}

export async function pendingIn(client: PoolClient, vendorId: string): Promise<BankChange | null> {
  const { rows } = await client.query<Row>(
    `SELECT ${COLUMNS} FROM vendor_bank_change c JOIN vendor v ON v.id = c.vendor_id
      WHERE c.vendor_id = $1 AND c.state = 'pending' AND c.expires_at >= now()`,
    [vendorId],
  );
  return rows[0] ? toChange(rows[0]) : null;
}

interface PendingRow {
  id: string;
  branch_id: string;
  vendor_name: string;
  proposed_by: string;
  route_recorded_by: string | null;
  route_account_id: string | null;
  bank_account_holder: string;
  bank_ifsc: string;
  bank_account_last4: string;
}

/** The change, locked, if it is this vendor's and still pending; otherwise the reason it is not. */
async function pendingRow(client: PoolClient, vendorId: string, id: string, audit: AuditRecorder): Promise<PendingRow> {
  await lapse(client, audit);
  const { rows } = await client.query<PendingRow & { state: string }>(
    `SELECT c.id, c.branch_id, v.display_name AS vendor_name, c.proposed_by, c.route_recorded_by,
            c.route_account_id, c.bank_account_holder, c.bank_ifsc, c.bank_account_last4, c.state
       FROM vendor_bank_change c JOIN vendor v ON v.id = c.vendor_id
      WHERE c.id = $1 AND c.vendor_id = $2
      FOR UPDATE OF c`,
    [id, vendorId],
  );
  const row = rows[0];
  if (!row) throw new NotFoundException('No such bank change for this vendor.');
  if (row.state !== 'pending') throw new ConflictException(`This bank change is already ${row.state}.`);
  return row;
}

/**
 * Pending changes past their seven days become `expired`, written down and
 * audited, before anything is decided - so a lapsed change is never approved.
 * The `audit` this is handed belongs to a mutation that audits its own step
 * too, so an expiry never stands as a transaction's only event by accident.
 */
async function lapse(client: PoolClient, audit: AuditRecorder): Promise<void> {
  const { rows } = await client.query<{ id: string; branch_id: string }>(
    `UPDATE vendor_bank_change SET state = 'expired', decided_at = now()
      WHERE state = 'pending' AND expires_at < now()
      RETURNING id, branch_id`,
  );
  for (const row of rows) {
    audit({
      action: 'vendor.bank_change_expired',
      entityType: 'vendor_bank_change',
      entityId: row.id,
      branchId: row.branch_id,
      summary: 'A bank change lapsed: nobody decided it within seven days',
      before: { state: 'pending' },
      after: { state: 'expired' },
    });
  }
}

function operator(): Actor {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException();
  return { userId: context.userId, label: `${context.actorLabel ?? 'An operator'} (platform)` };
}

function refusal(error: unknown): never {
  const e = error as { code?: string; message?: string; constraint?: string };
  if (e?.code === '23505') {
    if (e.constraint === 'vendor_route_account_unique') {
      throw new ConflictException('That Route linked account is already another vendor’s.');
    }
    throw new ConflictException('That would duplicate an existing record.');
  }
  if (e?.code === '23514') throw new UnprocessableEntityException(e.message ?? 'Refused by a rule.');
  throw error;
}
