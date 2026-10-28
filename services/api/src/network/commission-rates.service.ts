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
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import type { PlatformModule } from '../platform/platform-permission';
import type { CommissionScope, SellerKind } from '../payments/commission-rule';
import type {
  CommissionOverview,
  CommissionProposal,
  CommissionRate,
  ProposeCommissionRate,
} from './commission-rates.dto';

/**
 * Which rule a proposal or a rate is: its seller kind, scope and what the
 * scope names. Two rows with one key are one rule over time (S4-PAY-02).
 */
interface RuleKey {
  sellerKind: SellerKind;
  scope: CommissionScope;
  scopeRef: string | null;
}

const keyOf = (row: { seller_kind: SellerKind; scope: CommissionScope; scope_ref: string | null }): string =>
  `${row.seller_kind}|${row.scope}|${row.scope_ref ?? ''}`;

/** The rule in words, for a notice or an audit summary. */
function described(key: RuleKey, label?: string | null): string {
  const whose = key.sellerKind === 'creator' ? 'creators' : 'schools';
  const what =
    key.scope === 'default'
      ? `the ${whose}’ default`
      : key.scope === 'course'
        ? `one course (${key.scopeRef})`
        : key.scope === 'creator'
          ? `one creator (${key.scopeRef})`
          : `the ${key.scopeRef} category, for ${whose}`;
  return label ? `${what}, promotion "${label}"` : what;
}

/** The platform's permission cell for the rate (0114). */
export const COMMISSION_MODULE = 'network_commission' satisfies PlatformModule;

const PROPOSAL_ENTITY = 'network_commission_proposal';

/** How far ahead a rate may be set. A typo in the year is refused, not scheduled. */
const HORIZON_DAYS = 366;

/**
 * A platform operator sets the network commission rate, and a second one
 * agrees (S2-PAY-16, ADR-0015).
 *
 * S2-PAY-13's two-person rule, applied to the platform's terms instead of a
 * school's payout account. One operator holding A on network_commission
 * proposes a rate from a later moment; nothing changes. A different one
 * approves it, and only then is a network_commission row written - in the
 * same open-tenant transaction as the approval and its audit row. The rows
 * there are insert-only and every order snapshots its terms (0101), so a new
 * rate reaches orders opened from its moment on, and no order already opened.
 *
 * The proposal and the rate live in the open tenant. The operators are the
 * platform tenant's, so the platform's own trail gets a row for each act too,
 * and the other holders are told there by notice (0097), as S2-PAY-13 tells
 * a school's other approvers.
 *
 * The database is the floor under every rule here (0113): one pending
 * proposal, decided once, never approved by its proposer, after it lapsed,
 * or after the moment it was to start.
 */
@Injectable()
export class CommissionRatesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
  ) {}

  async overview(): Promise<CommissionOverview> {
    const open = await this.open.ids();
    const { rates, proposals } = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows: rates } = await client.query<RateRow>(
        `SELECT id, rate_bp, gst_rate_bp, platform_account_ref, effective_from, decided_by_label,
                note, seller_kind, scope, scope_ref, effective_to, promo_label,
                (effective_from <= now()) AS started,
                (effective_to IS NOT NULL AND effective_to <= now()) AS ended
           FROM network_commission
          ORDER BY effective_from DESC
          LIMIT 500`,
      );
      const { rows: proposals } = await client.query<ProposalRow>(
        `SELECT ${COLUMNS} FROM network_commission_proposal p
          ORDER BY p.proposed_at DESC, p.id DESC
          LIMIT 20`,
      );
      return { rates, proposals };
    });

    // The latest started rule of each key is the one that counts; it is in
    // force unless it has ended.
    const latest = new Map<string, string>();
    for (const r of rates) if (r.started && !latest.has(keyOf(r))) latest.set(keyOf(r), r.id);
    const all = rates.map((r) => toRate(r, latest.get(keyOf(r))));
    const mapped = proposals.map(toProposal);
    const defaultOf = (kind: SellerKind) =>
      all.find((r) => r.sellerKind === kind && r.scope === 'default' && r.status === 'in_force') ?? null;
    return {
      inForce: defaultOf('school'),
      creatorDefault: defaultOf('creator'),
      rates: all,
      pending: mapped.find((p) => p.state === 'pending') ?? null,
      proposals: mapped,
    };
  }

  async propose(body: ProposeCommissionRate): Promise<CommissionProposal> {
    const me = caller();
    const key: RuleKey = {
      sellerKind: body.sellerKind ?? 'school',
      scope: body.scope ?? 'default',
      scopeRef: body.scopeRef?.trim() || null,
    };
    const promo = body.promoLabel?.trim() || null;
    if ((key.scope === 'default') !== (key.scopeRef === null)) {
      throw new UnprocessableEntityException(
        key.scope === 'default'
          ? 'A default names nothing: leave scopeRef out.'
          : `A ${key.scope} rule names its ${key.scope}: scopeRef.`,
      );
    }
    if (key.scope === 'creator' && key.sellerKind !== 'creator') {
      throw new UnprocessableEntityException('A creator rule is for creators’ sales: sellerKind creator.');
    }
    const gstRateBp = body.gstRateBp ?? 1800;
    const account = body.platformAccountRef ?? null;
    if (body.rateBp > 0 && !account) {
      throw new UnprocessableEntityException(
        'A rate above 0% needs the platform’s linked account, or the commission has nowhere to go.',
      );
    }
    const from = new Date(body.effectiveFrom);
    if (Number.isNaN(from.getTime())) throw new UnprocessableEntityException('effectiveFrom is not a time.');
    if (from.getTime() <= Date.now()) {
      throw new UnprocessableEntityException(
        'A new rate starts later than now. Orders already opened keep their terms either way.',
      );
    }
    if (from.getTime() > Date.now() + HORIZON_DAYS * 86_400_000) {
      throw new UnprocessableEntityException('A new rate starts within a year.');
    }
    const to = body.effectiveTo ? new Date(body.effectiveTo) : null;
    if (to && key.scope === 'default') {
      throw new UnprocessableEntityException('A default never ends; every sale falls through to it.');
    }
    if (to && !(to.getTime() > from.getTime())) {
      throw new UnprocessableEntityException('A rule ends after it starts.');
    }

    const open = await this.open.ids();
    const id = await this.inOpen(me, async (client, audit) => {
      await this.lapse(client, audit);
      await refuseUnknownTarget(client, key);
      await refuseTakenMoment(client, key, from);

      // A newer proposal for the same rule replaces the pending one; a
      // proposal for any other rule waits on its own.
      const { rows: replaced } = await client.query<{ id: string; rate_bp: number }>(
        `UPDATE network_commission_proposal
            SET state = 'replaced', decided_by = $1, decided_by_label = $2, decided_at = now()
          WHERE state = 'pending' AND seller_kind = $3 AND scope = $4
            AND scope_ref IS NOT DISTINCT FROM $5
          RETURNING id, rate_bp`,
        [me.userId, me.label, key.sellerKind, key.scope, key.scopeRef],
      );
      for (const old of replaced) {
        audit({
          action: 'network_commission.proposal_replaced',
          entityType: PROPOSAL_ENTITY,
          entityId: old.id,
          branchId: open.branchId,
          summary: `A newer proposal replaced the one for ${percent(old.rate_bp)}`,
          before: { state: 'pending' },
          after: { state: 'replaced' },
        });
      }

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO network_commission_proposal
           (tenant_id, branch_id, rate_bp, gst_rate_bp, platform_account_ref, effective_from, note,
            proposed_by, proposed_by_label, seller_kind, scope, scope_ref, effective_to, promo_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id`,
        [
          open.branchId,
          body.rateBp,
          gstRateBp,
          account,
          from,
          body.note.trim(),
          me.userId,
          me.label,
          key.sellerKind,
          key.scope,
          key.scopeRef,
          to,
          promo,
        ],
      );
      const created = rows[0];
      if (!created) throw new ConflictException('The proposal could not be recorded.');

      audit({
        action: 'network_commission.proposed',
        entityType: PROPOSAL_ENTITY,
        entityId: created.id,
        branchId: open.branchId,
        summary: `Proposed: a network commission of ${percent(body.rateBp)} for ${described(key, promo)} from ${from.toISOString()}`,
        reason: body.note.trim(),
        after: {
          rateBp: body.rateBp,
          gstRateBp,
          platformAccountRef: account,
          effectiveFrom: from.toISOString(),
          effectiveTo: to?.toISOString() ?? null,
          ...key,
          promoLabel: promo,
          state: 'pending',
        },
      });
      return created.id;
    });

    // The platform's own trail, and the other holders told, in one transaction.
    await this.db.mutate(async (client, audit) => {
      await notifyHolders(client, audit, {
        proposalId: id,
        proposer: me.userId,
        proposerLabel: me.label,
        rateBp: body.rateBp,
        from,
        what: described(key, promo),
      });
      audit({
        action: 'network_commission.proposed',
        entityType: PROPOSAL_ENTITY,
        entityId: id,
        summary: `Proposed a network commission of ${percent(body.rateBp)} for ${described(key, promo)} from ${from.toISOString()}`,
        reason: body.note.trim(),
        after: { rateBp: body.rateBp, gstRateBp, effectiveFrom: from.toISOString(), ...key },
      });
    });

    return this.read(id);
  }

  /**
   * The second operator, and the only path by which the rate changes outside
   * a migration.
   *
   * The proposal row is locked first, so of two operators approving at once
   * the second waits, then finds it approved and is refused.
   */
  async approve(id: string): Promise<CommissionProposal> {
    const me = caller();
    const open = await this.open.ids();

    const outcome = await this.inOpen(me, async (client, audit): Promise<'approved' | 'lapsed'> => {
      const proposal = await locked(client, id);
      if (proposal.state !== 'pending') {
        throw new ConflictException(`That proposal is already ${proposal.state}.`);
      }
      if (proposal.lapsed) {
        await expire(client, audit, proposal, open.branchId);
        return 'lapsed';
      }
      if (proposal.proposed_by === me.userId) {
        throw new ForbiddenException(
          'You proposed this rate, so a different operator who may set it must approve it.',
        );
      }
      const key = ruleKey(proposal);
      await refuseTakenMoment(client, key, proposal.effective_from);

      const before = await inForce(client, key);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO network_commission
           (tenant_id, branch_id, rate_bp, gst_rate_bp, platform_account_ref, effective_from,
            decided_by_label, note, seller_kind, scope, scope_ref, effective_to, promo_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id`,
        [
          open.branchId,
          proposal.rate_bp,
          proposal.gst_rate_bp,
          proposal.platform_account_ref,
          proposal.effective_from,
          `Proposed by ${proposal.proposed_by_label}, approved by ${me.label}`,
          proposal.note,
          proposal.seller_kind,
          proposal.scope,
          proposal.scope_ref,
          proposal.effective_to,
          proposal.promo_label,
        ],
      );
      const commissionId = rows[0]?.id;
      await client.query(
        `UPDATE network_commission_proposal
            SET state = 'approved', decided_by = $2, decided_by_label = $3, decided_at = now(),
                commission_id = $4
          WHERE id = $1`,
        [id, me.userId, me.label, commissionId],
      );

      audit({
        action: 'network_commission.proposal_approved',
        entityType: PROPOSAL_ENTITY,
        entityId: id,
        branchId: open.branchId,
        summary: `Approved the rate proposed by ${proposal.proposed_by_label}`,
        before: { state: 'pending' },
        after: { state: 'approved', proposedBy: proposal.proposed_by, commissionId },
      });
      // And the terms themselves, before and after: "somebody changed the
      // rate" is not an audit trail.
      audit({
        action: 'network_commission.set',
        entityType: 'network_commission',
        entityId: commissionId,
        branchId: open.branchId,
        summary: `A network commission of ${percent(proposal.rate_bp)} for ${described(key, proposal.promo_label)} from ${proposal.effective_from.toISOString()}`,
        before: before ?? undefined,
        after: {
          rateBp: proposal.rate_bp,
          gstRateBp: proposal.gst_rate_bp,
          platformAccountRef: proposal.platform_account_ref,
          effectiveFrom: proposal.effective_from.toISOString(),
          effectiveTo: proposal.effective_to?.toISOString() ?? null,
          ...key,
          promoLabel: proposal.promo_label,
          proposal: id,
        },
      });
      return 'approved';
    });

    if (outcome === 'lapsed') {
      throw new ConflictException(
        'That proposal lapsed: it was not approved within seven days, or before it was to start. ' +
          'Propose it again.',
      );
    }

    const proposal = await this.read(id);
    await this.db.mutate((_client, audit) => {
      audit({
        action: 'network_commission.proposal_approved',
        entityType: PROPOSAL_ENTITY,
        entityId: id,
        summary: `Approved a network commission of ${percent(proposal.rateBp)} from ${proposal.effectiveFrom}`,
        after: { rateBp: proposal.rateBp, effectiveFrom: proposal.effectiveFrom },
      });
      return Promise.resolve();
    });
    return proposal;
  }

  /** Taking it back: the proposer, or another operator turning it down. */
  async withdraw(id: string): Promise<CommissionProposal> {
    const me = caller();
    const open = await this.open.ids();

    const outcome = await this.inOpen(me, async (client, audit): Promise<'withdrawn' | 'lapsed'> => {
      const proposal = await locked(client, id);
      if (proposal.state !== 'pending') {
        throw new ConflictException(`That proposal is already ${proposal.state}.`);
      }
      if (proposal.lapsed) {
        await expire(client, audit, proposal, open.branchId);
        return 'lapsed';
      }
      await client.query(
        `UPDATE network_commission_proposal
            SET state = 'withdrawn', decided_by = $2, decided_by_label = $3, decided_at = now()
          WHERE id = $1`,
        [id, me.userId, me.label],
      );
      audit({
        action: 'network_commission.proposal_withdrawn',
        entityType: PROPOSAL_ENTITY,
        entityId: id,
        branchId: open.branchId,
        summary: `Withdrew the proposal for ${percent(proposal.rate_bp)}`,
        before: { state: 'pending' },
        after: { state: 'withdrawn', byProposer: proposal.proposed_by === me.userId },
      });
      return 'withdrawn';
    });

    if (outcome === 'lapsed') throw new ConflictException('That proposal had already lapsed.');

    await this.db.mutate((_client, audit) => {
      audit({
        action: 'network_commission.proposal_withdrawn',
        entityType: PROPOSAL_ENTITY,
        entityId: id,
        summary: 'Withdrew a proposed network commission rate',
      });
      return Promise.resolve();
    });
    return this.read(id);
  }

  // ------------------------------------------------------------- internals

  /** One transaction in the open tenant, audited there under the operator's name. */
  private async inOpen<T>(
    me: Caller,
    fn: (client: PoolClient, audit: AuditRecorder) => Promise<T>,
  ): Promise<T> {
    const open = await this.open.ids();
    return this.db
      .mutateAsTenant({ tenantId: open.tenantId, actorLabel: me.label, requestId: currentRequestId() }, fn)
      .catch((error: unknown) => {
        // Two proposals for one moment, approved at once: the second loses.
        if ((error as { constraint?: string }).constraint === 'network_commission_one_per_moment') {
          throw new ConflictException('Another rate already starts at that moment.');
        }
        throw error;
      });
  }

  private async read(id: string): Promise<CommissionProposal> {
    const open = await this.open.ids();
    const row = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows } = await client.query<ProposalRow>(
        `SELECT ${COLUMNS} FROM network_commission_proposal p WHERE p.id = $1`,
        [id],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such proposal.');
    return toProposal(row);
  }

  /** Every pending proposal past its time, marked expired. */
  private async lapse(client: PoolClient, audit: AuditRecorder): Promise<void> {
    const open = await this.open.ids();
    const { rows } = await client.query<ProposalRow>(
      `SELECT ${COLUMNS} FROM network_commission_proposal p
        WHERE p.state = 'pending' AND (p.expires_at <= now() OR p.effective_from <= now())
        FOR UPDATE`,
    );
    for (const row of rows) await expire(client, audit, row, open.branchId);
  }
}

interface Caller {
  userId: string;
  label: string;
}

function caller(): Caller {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { userId: context.userId, label: `${context.actorLabel ?? 'An operator'} (platform)` };
}

const percent = (bp: number): string => `${(bp / 100).toFixed(2)}%`;

async function locked(client: PoolClient, id: string): Promise<ProposalRow> {
  const { rows } = await client.query<ProposalRow>(
    `SELECT ${COLUMNS} FROM network_commission_proposal p WHERE p.id = $1 FOR UPDATE`,
    [id],
  );
  const row = rows[0];
  if (!row) throw new NotFoundException('No such proposal.');
  return row;
}

async function expire(
  client: PoolClient,
  audit: AuditRecorder,
  row: ProposalRow,
  branchId: string,
): Promise<void> {
  await client.query(
    `UPDATE network_commission_proposal SET state = 'expired', decided_at = now() WHERE id = $1`,
    [row.id],
  );
  audit({
    action: 'network_commission.proposal_expired',
    entityType: PROPOSAL_ENTITY,
    entityId: row.id,
    branchId,
    summary: `The proposal for ${percent(row.rate_bp)} lapsed unapproved`,
    before: { state: 'pending' },
    after: { state: 'expired' },
  });
}

const ruleKey = (row: { seller_kind: SellerKind; scope: CommissionScope; scope_ref: string | null }): RuleKey => ({
  sellerKind: row.seller_kind,
  scope: row.scope,
  scopeRef: row.scope_ref,
});

/** network_commission_one_per_moment, said in words before the insert trips it. */
async function refuseTakenMoment(client: PoolClient, key: RuleKey, from: Date): Promise<void> {
  const { rows } = await client.query(
    `SELECT 1 FROM network_commission
      WHERE seller_kind = $1 AND scope = $2 AND scope_ref IS NOT DISTINCT FROM $3 AND effective_from = $4`,
    [key.sellerKind, key.scope, key.scopeRef, from],
  );
  if (rows.length) throw new ConflictException('Another rate already starts at that moment.');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What a rule names must exist: a course in the catalogue from that kind of
 * seller, a creator with a course there, a category. A mistyped id would be a
 * rule nothing ever matches, and nobody would notice.
 */
async function refuseUnknownTarget(client: PoolClient, key: RuleKey): Promise<void> {
  if (key.scope === 'default') return;
  if ((key.scope === 'course' || key.scope === 'creator') && !UUID.test(key.scopeRef ?? '')) {
    throw new UnprocessableEntityException(`No such ${key.scope}.`);
  }
  const { rows } =
    key.scope === 'course'
      ? await client.query('SELECT 1 FROM network_catalogue_entry WHERE id = $1 AND seller_kind = $2', [
          key.scopeRef,
          key.sellerKind,
        ])
      : key.scope === 'creator'
        ? await client.query(
            `SELECT 1 FROM network_catalogue_entry WHERE seller_tenant_id = $1 AND seller_kind = 'creator' LIMIT 1`,
            [key.scopeRef],
          )
        : await client.query('SELECT 1 FROM market_category WHERE slug = $1', [key.scopeRef]);
  if (!rows.length) throw new UnprocessableEntityException(`No such ${key.scope}.`);
}

async function inForce(
  client: PoolClient,
  key: RuleKey,
): Promise<{ rateBp: number; gstRateBp: number; platformAccountRef: string | null } | null> {
  const { rows } = await client.query<{ rate_bp: number; gst_rate_bp: number; platform_account_ref: string | null }>(
    `SELECT rate_bp, gst_rate_bp, platform_account_ref FROM network_commission
      WHERE seller_kind = $1 AND scope = $2 AND scope_ref IS NOT DISTINCT FROM $3
        AND effective_from <= now() AND (effective_to IS NULL OR effective_to > now())
      ORDER BY effective_from DESC LIMIT 1`,
    [key.sellerKind, key.scope, key.scopeRef],
  );
  const row = rows[0];
  return row
    ? { rateBp: row.rate_bp, gstRateBp: row.gst_rate_bp, platformAccountRef: row.platform_account_ref }
    : null;
}

/**
 * A notice to every other operator who could approve it (0097).
 *
 * Who that is comes from the permission rows, as the guard asks it: a live
 * grant naming no scope whose role holds A on network_commission. The
 * proposer is left out. Filed under the grant's branch, or the platform's
 * first (0114 gives it one); with none, there is nowhere to file it.
 */
async function notifyHolders(
  client: PoolClient,
  audit: AuditRecorder,
  input: { proposalId: string; proposer: string; proposerLabel: string; rateBp: number; from: Date; what: string },
): Promise<void> {
  const { rows } = await client.query<{ user_id: string; full_name: string; branch_id: string | null }>(
    `SELECT DISTINCT ON (u.id) u.id AS user_id, u.full_name,
            COALESCE(g.branch_id,
                     (SELECT b.id FROM branch b ORDER BY b.created_at, b.id LIMIT 1)) AS branch_id
       FROM role_grant g
       JOIN role_permission p ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
       JOIN app_user u ON u.id = g.user_id AND u.tenant_id = g.tenant_id
      WHERE p.module = $2
        AND p.level = 'A'
        AND app_tenant_has_module(g.tenant_id, p.module)
        AND g.scope IS NULL
        AND g.valid_from <= now()
        AND (g.valid_until IS NULL OR g.valid_until > now())
        AND u.status = 'active'
        AND u.id <> $1
      ORDER BY u.id, g.branch_id NULLS FIRST`,
    [input.proposer, COMMISSION_MODULE],
  );
  for (const holder of rows) {
    if (!holder.branch_id) continue;
    const { rows: written } = await client.query<{ id: string }>(
      `INSERT INTO user_notice
         (tenant_id, branch_id, user_id, kind, title, body, about_type, about_id)
       VALUES (app_current_tenant_id(), $1, $2, 'network_commission_proposed', $3, $4, $5, $6)
       RETURNING id`,
      [
        holder.branch_id,
        holder.user_id,
        'A network commission rate needs your approval',
        `${input.proposerLabel} proposed a network commission of ${percent(input.rateBp)} for ${input.what} from ` +
          `${input.from.toISOString()}. Nothing changes until a different operator approves it, ` +
          'within seven days and before it starts. If you did not expect this, withdraw it.',
        PROPOSAL_ENTITY,
        input.proposalId,
      ],
    );
    audit({
      action: 'user_notice.created',
      entityType: 'user_notice',
      entityId: written[0]?.id,
      branchId: holder.branch_id,
      summary: `Told ${holder.full_name} a network commission rate awaits approval`,
      after: { userId: holder.user_id, kind: 'network_commission_proposed', proposal: input.proposalId },
    });
  }
}

const COLUMNS = `p.id, p.rate_bp, p.gst_rate_bp, p.platform_account_ref, p.effective_from, p.note,
                 p.seller_kind, p.scope, p.scope_ref, p.effective_to, p.promo_label,
                 p.proposed_by, p.proposed_by_label, p.proposed_at, p.expires_at, p.state,
                 p.decided_by_label, p.decided_at,
                 (p.expires_at <= now() OR p.effective_from <= now()) AS lapsed`;

interface RateRow {
  id: string;
  rate_bp: number;
  gst_rate_bp: number;
  platform_account_ref: string | null;
  effective_from: Date;
  decided_by_label: string;
  note: string | null;
  seller_kind: SellerKind;
  scope: CommissionScope;
  scope_ref: string | null;
  effective_to: Date | null;
  promo_label: string | null;
  started: boolean;
  ended: boolean;
}

interface ProposalRow {
  id: string;
  rate_bp: number;
  gst_rate_bp: number;
  platform_account_ref: string | null;
  effective_from: Date;
  note: string;
  seller_kind: SellerKind;
  scope: CommissionScope;
  scope_ref: string | null;
  effective_to: Date | null;
  promo_label: string | null;
  proposed_by: string;
  proposed_by_label: string;
  proposed_at: Date;
  expires_at: Date;
  state: CommissionProposal['state'];
  decided_by_label: string | null;
  decided_at: Date | null;
  lapsed: boolean;
}

function toRate(row: RateRow, latestId: string | undefined): CommissionRate {
  return {
    id: row.id,
    ...target(row),
    rateBp: row.rate_bp,
    gstRateBp: row.gst_rate_bp,
    platformAccountRef: row.platform_account_ref,
    effectiveFrom: row.effective_from.toISOString(),
    decidedBy: row.decided_by_label,
    note: row.note,
    status: !row.started ? 'scheduled' : row.ended ? 'ended' : row.id === latestId ? 'in_force' : 'past',
  };
}

function toProposal(row: ProposalRow): CommissionProposal {
  const state = row.state === 'pending' && row.lapsed ? 'expired' : row.state;
  const me = currentContext()?.userId;
  return {
    id: row.id,
    ...target(row),
    rateBp: row.rate_bp,
    gstRateBp: row.gst_rate_bp,
    platformAccountRef: row.platform_account_ref,
    effectiveFrom: row.effective_from.toISOString(),
    note: row.note,
    state,
    proposedBy: row.proposed_by_label,
    proposedAt: row.proposed_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    decidedBy: row.decided_by_label,
    decidedAt: row.decided_at?.toISOString() ?? null,
    canApprove: state === 'pending' && me !== undefined && me !== row.proposed_by,
  };
}

function target(row: {
  seller_kind: SellerKind;
  scope: CommissionScope;
  scope_ref: string | null;
  effective_to: Date | null;
  promo_label: string | null;
}) {
  return {
    sellerKind: row.seller_kind,
    scope: row.scope,
    scopeRef: row.scope_ref,
    effectiveTo: row.effective_to?.toISOString() ?? null,
    promoLabel: row.promo_label,
  };
}
