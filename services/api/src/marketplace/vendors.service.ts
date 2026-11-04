import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { PlatformModule } from '../platform/platform-permission';
import { pendingIn } from './bank-changes.service';
import type {
  ApproveForSchool,
  CreateVendor,
  DecideKyc,
  KycEvent,
  KycState,
  RequestKycMove,
  RevokeForSchool,
  UpdateVendor,
  Vendor,
  VendorDetail,
  VendorDetails,
  VendorSchool,
} from './marketplace.dto';

/** The platform's permission cell for vendors (0155). */
export const VENDORS_MODULE = 'marketplace_vendors' satisfies PlatformModule;

/**
 * Every legal KYC move, and the cell it needs. The database refuses any other
 * (vendor_kyc_guard, 0154); this is the same table, so the API can answer
 * with the rule instead of a constraint name, and so the controller's level
 * and the move agree.
 *
 *   W  draft -> submitted, submitted -> draft, rejected|suspended -> draft
 *   A  submitted -> under_review, under_review -> approved | rejected,
 *      approved -> suspended, suspended -> approved
 */
export const KYC_MOVES: Readonly<Record<KycState, Partial<Record<KycState, 'W' | 'A'>>>> = {
  draft: { submitted: 'W' },
  submitted: { draft: 'W', under_review: 'A' },
  under_review: { approved: 'A', rejected: 'A' },
  approved: { suspended: 'A' },
  rejected: { draft: 'W' },
  suspended: { approved: 'A', draft: 'W' },
};

/** Moves that are a judgement about a vendor, and so must say why. */
export function needsReason(from: KycState, to: KycState): boolean {
  return (
    to === 'rejected' ||
    to === 'suspended' ||
    (from === 'suspended' && to === 'approved') ||
    ((from === 'rejected' || from === 'suspended') && to === 'draft')
  );
}

/** What must be on file before a vendor is approved; the database checks the same (vendor_kyc_complete_when_live). */
const REQUIRED: ReadonlyArray<[keyof Row, string]> = [
  ['legal_name', 'legalName'],
  ['gstin', 'gstin'],
  ['pan', 'pan'],
  ['bank_account_holder', 'bankAccountHolder'],
  ['bank_ifsc', 'bankIfsc'],
  ['bank_account_last4', 'bankAccountLast4'],
  ['route_account_id', 'routeAccountId'],
];

const KYC_FIELDS: ReadonlyArray<[keyof VendorDetails, string]> = [
  ['legalName', 'legal_name'],
  ['categories', 'categories'],
  ['gstin', 'gstin'],
  ['pan', 'pan'],
  ['bankAccountHolder', 'bank_account_holder'],
  ['bankIfsc', 'bank_ifsc'],
  ['bankAccountLast4', 'bank_account_last4'],
  ['routeAccountId', 'route_account_id'],
  ['commissionRateBp', 'commission_rate_bp'],
  ['commissionGstRateBp', 'commission_gst_rate_bp'],
];

const OTHER_FIELDS: ReadonlyArray<[keyof UpdateVendor, string]> = [
  ['displayName', 'display_name'],
  ['contactEmail', 'contact_email'],
  ['contactPhone', 'contact_phone'],
];

/**
 * Vendors and their KYC, for the platform's operators (S4-MKT-01, ADR-0022).
 *
 * Everything here runs in the platform tenant, the caller's own: vendors live
 * there, under the ordinary tenant policy, and no school reads them. The one
 * school-shaped fact - which schools a vendor may sell at - is a platform row
 * too, and the school is checked against the operator's roster (0128/0139)
 * rather than read from the school.
 *
 * The state machine is the database's. This service decides who may ask for
 * which move (KYC_MOVES), refuses an approval by whoever entered the details
 * and an approval with details missing before the database has to, and writes
 * audit_event in the same transaction as the move and its vendor_kyc_event row.
 */
@Injectable()
export class VendorsService {
  constructor(private readonly db: DatabaseService) {}

  async list(state?: KycState): Promise<Vendor[]> {
    const rows = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT ${COLUMNS} FROM vendor v
          WHERE ($1::text IS NULL OR v.kyc_state = $1)
          ORDER BY v.display_name, v.id
          LIMIT 500`,
        [state ?? null],
      );
      return rows;
    });
    return rows.map(toVendor);
  }

  async read(id: string): Promise<VendorDetail> {
    return this.db.withCurrentTenant(async (client) => {
      const row = await one(client, id);
      const { rows: events } = await client.query<EventRow>(
        `SELECT from_state, to_state, reason, actor_label, occurred_at
           FROM vendor_kyc_event WHERE vendor_id = $1 ORDER BY occurred_at, id`,
        [id],
      );
      const { rows: schools } = await client.query<SchoolRow>(
        `SELECT school_id, state, reason, decided_by_label, updated_at
           FROM vendor_school WHERE vendor_id = $1 ORDER BY created_at, id`,
        [id],
      );
      const names = await schoolNames(client);
      return {
        ...toVendor(row),
        history: events.map(toEvent),
        schools: schools.map((s) => toSchool(s, names)),
        pendingBankChange: await pendingIn(client, id),
      };
    });
  }

  async create(body: CreateVendor): Promise<VendorDetail> {
    const me = caller();
    const id = await this.db.mutate(async (client, audit) => {
      const branchId = await platformBranch(client);
      const { rows } = await client
        .query<{ id: string }>(
          `INSERT INTO vendor
             (tenant_id, branch_id, display_name, legal_name, categories, contact_email, contact_phone,
              gstin, pan, bank_account_holder, bank_ifsc, bank_account_last4, route_account_id,
              commission_rate_bp, commission_gst_rate_bp, kyc_entered_by, kyc_entered_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
                   coalesce($13, (SELECT default_rate_bp FROM seller_pricing WHERE effective_from <= now() ORDER BY effective_from DESC LIMIT 1), 500), coalesce($14, 1800), $15, $16)
           RETURNING id`,
          [
            branchId,
            body.displayName.trim(),
            clean(body.legalName),
            body.categories ?? [],
            clean(body.contactEmail),
            clean(body.contactPhone),
            clean(body.gstin),
            clean(body.pan),
            clean(body.bankAccountHolder),
            clean(body.bankIfsc),
            clean(body.bankAccountLast4),
            clean(body.routeAccountId),
            body.commissionRateBp ?? null,
            body.commissionGstRateBp ?? null,
            me.userId,
            me.label,
          ],
        )
        .catch(refusal);
      const made = rows[0];
      if (!made) throw new ConflictException('The vendor could not be recorded.');
      audit({
        action: 'vendor.created',
        entityType: 'vendor',
        entityId: made.id,
        branchId,
        summary: `Added the vendor ${body.displayName.trim()}, in draft`,
        after: redact(body),
      });
      return made.id;
    });
    return this.read(id);
  }

  /**
   * Edits a vendor. The KYC details change only in draft - the database
   * refuses otherwise - and whoever changes them becomes the person who may
   * not approve them.
   */
  async update(id: string, body: UpdateVendor): Promise<VendorDetail> {
    const me = caller();
    await this.db.mutate(async (client, audit) => {
      const before = await one(client, id, true);
      const sets: string[] = [];
      const values: unknown[] = [id];
      const changed: Record<string, unknown> = {};
      let kyc = false;
      for (const [key, column] of [...KYC_FIELDS, ...OTHER_FIELDS]) {
        const value = body[key];
        if (value === undefined) continue;
        const next = typeof value === 'string' ? clean(value) : value;
        values.push(next);
        sets.push(`${column} = $${values.length}`);
        changed[key] = next;
        if (KYC_FIELDS.some(([k]) => k === key)) kyc = true;
      }
      if (!sets.length) throw new UnprocessableEntityException('Nothing to change.');
      // S4-MKT-02: during review the platform records the Route linked account
      // it made from the submitted details - that, and nothing else. The
      // recorder becomes the enterer below, so somebody else approves (0184).
      const linkedAccountDuringReview =
        before.kyc_state === 'under_review' &&
        Object.keys(changed).length === 1 &&
        typeof changed.routeAccountId === 'string';
      if (kyc && before.kyc_state !== 'draft' && !linkedAccountDuringReview) {
        throw new ConflictException(
          before.kyc_state === 'under_review'
            ? 'This vendor is under review. Only its Route linked account can be recorded now.'
            : `This vendor is ${before.kyc_state}. Its KYC details change only in draft: reopen it first.`,
        );
      }
      if (kyc) {
        values.push(me.userId, me.label);
        sets.push(`kyc_entered_by = $${values.length - 1}`, `kyc_entered_by_label = $${values.length}`);
      }
      await client.query(`UPDATE vendor SET ${sets.join(', ')} WHERE id = $1`, values).catch(refusal);
      audit({
        action: 'vendor.updated',
        entityType: 'vendor',
        entityId: id,
        branchId: before.branch_id,
        summary: `Changed ${Object.keys(changed).join(', ')} of ${before.display_name}`,
        before: redact(pick(toVendor(before), Object.keys(changed))),
        after: redact(changed),
      });
    });
    return this.read(id);
  }

  /** The W moves: submit, withdraw, reopen. */
  request(id: string, body: RequestKycMove): Promise<VendorDetail> {
    return this.move(id, body.to, body.reason, 'W');
  }

  /** The A moves: pick up for review, approve, reject, suspend, reinstate. */
  decide(id: string, body: DecideKyc): Promise<VendorDetail> {
    return this.move(id, body.to, body.reason, 'A');
  }

  private async move(id: string, to: KycState, reason: string | undefined, held: 'W' | 'A'): Promise<VendorDetail> {
    const me = caller();
    const why = clean(reason);
    await this.db.mutate(async (client, audit) => {
      const before = await one(client, id, true);
      const from = before.kyc_state;
      const needs = KYC_MOVES[from][to];
      if (!needs) throw new ConflictException(`A vendor cannot go from ${from} to ${to}.`);
      // The route's level is the move's: a W route cannot make an A move.
      if (needs !== held) throw new ForbiddenException('Not permitted.');
      if (needsReason(from, to) && !why) {
        throw new UnprocessableEntityException(`Moving a vendor from ${from} to ${to} needs a reason.`);
      }
      if (to === 'approved') {
        const missing = missingFor(before);
        if (missing.length) {
          throw new UnprocessableEntityException({
            message: `Not approved: ${missing.join(', ')} still missing.`,
            code: 'kyc_incomplete',
            missing,
          });
        }
        if (before.kyc_entered_by === me.userId) {
          throw new ForbiddenException(
            'You entered these KYC details, so a different operator who may approve vendors must approve them.',
          );
        }
      }

      await client
        .query(
          `UPDATE vendor
              SET kyc_state = $2, state_changed_by = $3, state_changed_by_label = $4, state_reason = $5
            WHERE id = $1`,
          [id, to, me.userId, me.label, why],
        )
        .catch(refusal);

      audit({
        action: `vendor.kyc_${to}`,
        entityType: 'vendor',
        entityId: id,
        branchId: before.branch_id,
        summary: `${before.display_name}: KYC ${from} to ${to}`,
        reason: why ?? undefined,
        before: { kycState: from },
        after: { kycState: to },
      });

      // A suspended vendor's approvals for schools stand, and its SKUs leave
      // every catalogue because the catalogue reads asks for `approved`. So
      // reinstating brings them back as they were, with nothing to rebuild.
    });
    return this.read(id);
  }

  async approveForSchool(id: string, body: ApproveForSchool): Promise<VendorDetail> {
    const me = caller();
    const why = body.reason.trim();
    await this.db.mutate(async (client, audit) => {
      const vendor = await one(client, id, true);
      if (vendor.kyc_state !== 'approved') {
        throw new ConflictException(`Only an approved vendor sells at a school; this one is ${vendor.kyc_state}.`);
      }
      const names = await schoolNames(client);
      // The same answer whether it is not a school or does not exist.
      if (!names.has(body.schoolId)) throw new NotFoundException('No such school.');

      const { rows } = await client.query<{ id: string; state: string; was: string | null }>(
        `INSERT INTO vendor_school (tenant_id, branch_id, vendor_id, school_id, state, reason, decided_by, decided_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, 'active', $4, $5, $6)
         ON CONFLICT (vendor_id, school_id) DO UPDATE
           SET state = 'active', reason = EXCLUDED.reason, decided_by = EXCLUDED.decided_by,
               decided_by_label = EXCLUDED.decided_by_label
           WHERE vendor_school.state <> 'active'
         RETURNING id, state, (SELECT s.state FROM vendor_school s WHERE s.vendor_id = $2 AND s.school_id = $3) AS was`,
        [vendor.branch_id, id, body.schoolId, why, me.userId, me.label],
      );
      if (!rows[0]) throw new ConflictException('This vendor is already approved for that school.');

      audit({
        action: 'vendor.school_approved',
        entityType: 'vendor_school',
        entityId: rows[0].id,
        branchId: vendor.branch_id,
        summary: `${vendor.display_name} may sell at ${names.get(body.schoolId)}`,
        reason: why,
        before: { state: rows[0].was ?? null },
        after: { vendorId: id, schoolId: body.schoolId, state: 'active' },
      });
    });
    return this.read(id);
  }

  async revokeForSchool(id: string, schoolId: string, body: RevokeForSchool): Promise<VendorDetail> {
    const me = caller();
    const why = body.reason.trim();
    await this.db.mutate(async (client, audit) => {
      const vendor = await one(client, id);
      const { rows } = await client.query<{ id: string }>(
        `UPDATE vendor_school
            SET state = 'revoked', reason = $3, decided_by = $4, decided_by_label = $5
          WHERE vendor_id = $1 AND school_id = $2 AND state = 'active'
          RETURNING id`,
        [id, schoolId, why, me.userId, me.label],
      );
      if (!rows[0]) throw new NotFoundException('This vendor is not approved for that school.');
      audit({
        action: 'vendor.school_revoked',
        entityType: 'vendor_school',
        entityId: rows[0].id,
        branchId: vendor.branch_id,
        summary: `${vendor.display_name} no longer sells at that school`,
        reason: why,
        before: { state: 'active' },
        after: { vendorId: id, schoolId, state: 'revoked' },
      });
    });
    return this.read(id);
  }
}

// ------------------------------------------------------------------ helpers

const COLUMNS = `v.id, v.branch_id, v.display_name, v.legal_name, v.categories, v.contact_email, v.contact_phone,
  v.gstin, v.pan, v.state_code, v.bank_account_holder, v.bank_ifsc, v.bank_account_last4, v.route_account_id,
  v.commission_rate_bp, v.commission_gst_rate_bp, v.kyc_state, v.kyc_entered_by, v.kyc_entered_by_label,
  v.state_reason, v.state_changed_at, v.approved_by_label, v.approved_at, v.created_at`;

interface Row {
  id: string;
  branch_id: string;
  display_name: string;
  legal_name: string | null;
  categories: string[];
  contact_email: string | null;
  contact_phone: string | null;
  gstin: string | null;
  pan: string | null;
  state_code: string | null;
  bank_account_holder: string | null;
  bank_ifsc: string | null;
  bank_account_last4: string | null;
  route_account_id: string | null;
  commission_rate_bp: number;
  commission_gst_rate_bp: number;
  kyc_state: KycState;
  kyc_entered_by: string;
  kyc_entered_by_label: string;
  state_reason: string | null;
  state_changed_at: Date | null;
  approved_by_label: string | null;
  approved_at: Date | null;
  created_at: Date;
}

interface EventRow {
  from_state: KycState | null;
  to_state: KycState;
  reason: string | null;
  actor_label: string;
  occurred_at: Date;
}

interface SchoolRow {
  school_id: string;
  state: 'active' | 'revoked';
  reason: string;
  decided_by_label: string;
  updated_at: Date;
}

async function one(client: PoolClient, id: string, lock = false): Promise<Row> {
  const { rows } = await client.query<Row>(
    `SELECT ${COLUMNS} FROM vendor v WHERE v.id = $1${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  const row = rows[0];
  if (!row) throw new NotFoundException('No such vendor.');
  return row;
}

function missingFor(row: Row): string[] {
  const missing = REQUIRED.filter(([column]) => {
    const value = row[column];
    return value === null || value === undefined || (typeof value === 'string' && !value.trim());
  }).map(([, name]) => name);
  if (!row.categories.length) missing.push('categories');
  return missing;
}

function toVendor(row: Row): Vendor {
  return {
    id: row.id,
    displayName: row.display_name,
    legalName: row.legal_name,
    categories: row.categories as Vendor['categories'],
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    gstin: row.gstin,
    pan: maskPan(row.pan),
    stateCode: row.state_code,
    bankAccountHolder: row.bank_account_holder,
    bankIfsc: row.bank_ifsc,
    bankAccountLast4: row.bank_account_last4,
    routeAccountId: row.route_account_id,
    commissionRateBp: row.commission_rate_bp,
    commissionGstRateBp: row.commission_gst_rate_bp,
    kycState: row.kyc_state,
    kycEnteredByLabel: row.kyc_entered_by_label,
    stateReason: row.state_reason,
    stateChangedAt: row.state_changed_at?.toISOString() ?? null,
    approvedByLabel: row.approved_by_label,
    approvedAt: row.approved_at?.toISOString() ?? null,
    missingForApproval: missingFor(row),
    createdAt: row.created_at.toISOString(),
  };
}

function toEvent(row: EventRow): KycEvent {
  return {
    from: row.from_state,
    to: row.to_state,
    reason: row.reason,
    byLabel: row.actor_label,
    at: row.occurred_at.toISOString(),
  };
}

function toSchool(row: SchoolRow, names: Map<string, string>): VendorSchool {
  return {
    schoolId: row.school_id,
    schoolName: names.get(row.school_id) ?? null,
    state: row.state,
    reason: row.reason,
    decidedByLabel: row.decided_by_label,
    updatedAt: row.updated_at.toISOString(),
  };
}

/** Every school's name, from the operator's roster - which answers only the platform (0139). */
export async function schoolNames(client: PoolClient): Promise<Map<string, string>> {
  const { rows } = await client.query<{ id: string; name: string }>(
    'SELECT id, name FROM app_platform_school_roster()',
  );
  return new Map(rows.map((r) => [r.id, r.name]));
}

async function platformBranch(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    'SELECT id FROM branch WHERE tenant_id = app_current_tenant_id() ORDER BY created_at, id LIMIT 1',
  );
  const branch = rows[0];
  if (!branch) throw new ConflictException('The platform has no campus to file this under.');
  return branch.id;
}

function caller(): { userId: string; label: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException();
  return { userId: context.userId, label: `${context.actorLabel ?? 'An operator'} (platform)` };
}

/**
 * A PAN as everybody but its own vendor sees it (S4-MKT-02): the last four
 * characters. The vendor's own entry form (getVendorKyc) is the one place it
 * is shown whole.
 */
export function maskPan(pan: string | null): string | null {
  return pan ? `${'X'.repeat(pan.length - 4)}${pan.slice(-4)}` : null;
}

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function pick(source: object, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) out[key] = (source as Record<string, unknown>)[key];
  return out;
}

/** The trail records that bank and tax details changed, not the details themselves. */
function redact(values: object): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(values as Record<string, unknown>) };
  for (const key of ['pan', 'bankAccountLast4']) {
    if (out[key] !== undefined) out[key] = out[key] === null ? null : '(set)';
  }
  return out;
}

/** The database's refusals, as answers rather than 500s. */
function refusal(error: unknown): never {
  const e = error as { code?: string; message?: string; constraint?: string };
  if (e?.code === '23505') {
    if (e.constraint === 'vendor_route_account_unique') {
      throw new ConflictException('That Route linked account is already another vendor’s.');
    }
    if (e.constraint === 'vendor_gstin_unique') {
      throw new ConflictException('A vendor with that GSTIN is already on the platform.');
    }
    throw new ConflictException('That would duplicate an existing record.');
  }
  if (e?.code === '23514') throw new UnprocessableEntityException(e.message ?? 'Refused by a rule.');
  throw error;
}
