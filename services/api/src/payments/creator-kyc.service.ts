import {
  BadGatewayException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { isValidPan, maskPan } from '../alumni/tax-80g';
import type { AuditEvent, AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { RequestContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import type { PlatformModule } from '../platform/platform-permission';
import type {
  CreatorKyc,
  CreatorKycDecision,
  CreatorKycDecisionKind,
  CreatorKycDetails,
  CreatorKycReview,
  CreatorKycState,
  SubmitCreatorKyc,
} from './creator-kyc.dto';
import { openKycDetails, sealKycDetails } from './kyc-seal';
import { Razorpay, RazorpayError, RazorpayUnavailableError, scrub } from './razorpay';

/** The platform's cell for the queue (0160), and the creator's own (0157). */
export const CREATOR_KYC_MODULE = 'creator_kyc' satisfies PlatformModule;

/** Each decision, the state it moves to, where it may start, and what it must carry. */
const DECISIONS: Record<
  CreatorKycDecisionKind,
  { to: CreatorKycState; from: readonly CreatorKycState[]; revision: boolean; reason: boolean }
> = {
  approve: { to: 'active', from: ['submitted', 'suspended'], revision: true, reason: false },
  ask_for_info: { to: 'needs_info', from: ['submitted', 'active'], revision: true, reason: true },
  reject: { to: 'rejected', from: ['submitted', 'needs_info'], revision: true, reason: true },
  suspend: { to: 'suspended', from: ['submitted', 'active', 'needs_info'], revision: false, reason: true },
};

/**
 * Route's webhooks for a linked account: the word at the end of the event
 * name, the state it moves a creator to (if any), and where it may start.
 * `activated` and `under_review` move no state - a creator goes on sale when
 * the platform approves an account Route has activated.
 */
const ROUTE_EVENTS: Record<string, { to: CreatorKycState; from: readonly CreatorKycState[] } | null> = {
  activated: null,
  under_review: null,
  needs_clarification: { to: 'needs_info', from: ['submitted', 'active'] },
  rejected: { to: 'rejected', from: ['submitted', 'needs_info'] },
  suspended: { to: 'suspended', from: ['submitted', 'active', 'needs_info'] },
};

const ROUTE_LABEL = 'Razorpay Route';

interface KycRow {
  id: string;
  tenant_id: string;
  branch_id: string;
  state: CreatorKycState;
  revision: number;
  legal_name: string | null;
  pan_masked: string | null;
  bank_ifsc: string | null;
  bank_account_last4: string | null;
  route_account_id: string | null;
  route_stakeholder_id: string | null;
  route_product_id: string | null;
  route_status: string | null;
  route_error: string | null;
  route_event_at: Date | null;
  reason: string | null;
  submitted_at: Date | null;
  activated_at: Date | null;
  state_changed_at: Date | null;
  details_sealed: string | null;
}

interface ReviewRow {
  id: string;
  creator_tenant_id: string;
  display_name: string;
  legal_name: string | null;
  state_code: string | null;
  state: CreatorKycState;
  revision: number;
  pan_masked: string | null;
  bank_ifsc: string | null;
  bank_account_last4: string | null;
  route_account_id: string | null;
  route_status: string | null;
  route_error: string | null;
  reason: string | null;
  submitted_at: Date | null;
  state_changed_at: Date | null;
}

/** A Route webhook about a linked account, as much of it as is read. */
export interface RouteAccountEvent {
  event: string;
  account_id?: string;
  created_at?: number;
  payload?: {
    account?: { entity?: { id?: string; status?: string } };
    merchant_product?: {
      entity?: {
        merchant_id?: string;
        activation_status?: string;
        requirements?: { field_reference?: string; reason_code?: string; resolution_url?: string }[];
      };
    };
  };
}

/**
 * A creator's KYC and Route linked account (S4-PAY-01, ADR-0020 section 3).
 *
 * The creator's row (creator_kyc, migration 0159) is in the creator's own
 * tenant and is the truth. The platform's queue (creator_kyc_review) is a copy
 * in the platform tenant, written from the truth after every change - as
 * network_review is for courses - and is also how a Route webhook, which
 * names only a linked account, finds its creator.
 *
 * Every change is one transaction in one tenant with its audit_event. A
 * platform decision writes the creator's tenant first (audited there, so the
 * creator's own trail shows who decided) and then the platform's copy
 * (audited as the operator, in the platform's trail).
 *
 * The PAN and the bank account number are in the request and in the call to
 * Route, and nowhere else: not a column, not an audit row, not a log line.
 * What is kept is the PAN's last four, the account's last four and the IFSC.
 */
@Injectable()
export class CreatorKycService {
  private readonly logger = new Logger(CreatorKycService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly razorpay: Razorpay,
  ) {}

  // ---------------------------------------------------------- the creator

  async mine(): Promise<CreatorKyc> {
    return this.db.withCurrentTenant(async (client) => {
      await profileOf(client);
      return toKyc(await kycRow(client));
    });
  }

  /**
   * Submits, resubmits, or changes the bank account.
   *
   * Recorded first, as `submitted`, with only the masked facts; then Route is
   * asked, step by step, each id recorded as it comes back. If Route refuses
   * or does not answer, what it said is recorded, the creator stays
   * submitted, and submitting again resumes from the step that failed - never
   * opening a second account.
   *
   * From `active` this is a bank change: the creator leaves sale at once (the
   * payout account goes back to pending in the same transaction) until Route
   * has verified the new account and the platform approves again.
   */
  async submit(body: SubmitCreatorKyc): Promise<CreatorKyc> {
    const me = requireContext();
    const pan = body.pan.toUpperCase();
    if (!isValidPan(pan)) throw new UnprocessableEntityException('That is not a PAN the Income Tax Department issues.');
    const ifsc = body.ifsc.toUpperCase();
    const legalName = body.legalName.trim();
    if (!legalName) throw new UnprocessableEntityException('legalName must not be blank.');
    const masked = maskPan(pan) as string;
    const last4 = body.accountNumber.slice(-4);
    const label = me.actorLabel ?? 'The creator';
    // Sealed before anything is recorded: without the key nothing is kept at all.
    const sealed = sealKycDetails(
      { pan, accountNumber: body.accountNumber, email: body.email, address: body.address },
      me.tenantId,
    );

    const facts = await this.db.mutate(async (client, audit) => {
      const profile = await profileOf(client);
      const before = await kycRow(client, true);

      let row: KycRow;
      if (!before) {
        const { rows } = await client
          .query<KycRow>(
            `INSERT INTO creator_kyc
               (tenant_id, branch_id, state, legal_name, pan_masked, bank_ifsc, bank_account_last4,
                details_sealed, route_event_at, state_changed_by, state_changed_by_label)
             VALUES (app_current_tenant_id(), $1, 'submitted', $2, $3, $4, $5, $6,
                     date_trunc('second', now()), $7, $8)
             RETURNING *`,
            [profile.branch_id, legalName, masked, ifsc, last4, sealed, me.userId ?? null, label],
          )
          .catch(refusal);
        row = rows[0]!;
      } else {
        if (before.state === 'rejected') {
          throw new ConflictException({
            message: `This KYC was rejected: ${before.reason ?? 'no reason given'}. It cannot be submitted again.`,
            code: 'creator_kyc_rejected',
          });
        }
        if (before.state === 'suspended') {
          throw new ConflictException({
            message: `This KYC is suspended: ${before.reason ?? 'no reason given'}. The platform must reinstate it.`,
            code: 'creator_kyc_suspended',
          });
        }
        if (before.route_account_id && before.pan_masked && before.pan_masked !== masked) {
          throw new ConflictException({
            message: 'The PAN is fixed once the linked account exists. A different PAN is a different creator.',
            code: 'creator_kyc_pan_fixed',
          });
        }
        const { rows } = await client
          .query<KycRow>(
            `UPDATE creator_kyc
                SET state = 'submitted', legal_name = $1, pan_masked = $2, bank_ifsc = $3,
                    bank_account_last4 = $4, details_sealed = $5, route_status = NULL, route_error = NULL,
                    route_event_at = date_trunc('second', now()),
                    state_changed_by = $6, state_changed_by_label = $7
              WHERE id = $8
              RETURNING *`,
            [legalName, masked, ifsc, last4, sealed, me.userId ?? null, label, before.id],
          )
          .catch(refusal);
        row = rows[0]!;
        if (before.state === 'active') {
          await payoutFollows(client, row);
        }
      }

      const bankChanged = !!before && (before.bank_ifsc !== ifsc || before.bank_account_last4 !== last4);
      audit({
        action: before?.state === 'active' ? 'creator_kyc.bank_changed' : 'creator_kyc.submitted',
        entityType: 'creator_kyc',
        entityId: row.id,
        branchId: row.branch_id,
        summary:
          before?.state === 'active'
            ? `Bank account changed to ${ifsc} ****${last4}; off sale until verified again`
            : `KYC submitted (revision ${row.revision}): PAN ${masked}, ${ifsc} ****${last4}`,
        before: before ? publicFacts(before) : null,
        after: { ...publicFacts(row), bankChanged },
      });

      const { rows: who } = await client.query<{ phone: string; state_name: string }>(
        `SELECT t.creator_phone AS phone, gst_state_name(p.state_code) AS state_name
           FROM creator_profile p JOIN tenant t ON t.id = p.tenant_id`,
      );
      return { row, phone: who[0]?.phone ?? '', stateName: who[0]?.state_name ?? '' };
    });

    await this.syncQueue(me.tenantId, null);
    await this.onboard(me, facts.row, { ...body, pan, ifsc, legalName }, facts.phone, facts.stateName);
    return this.mine();
  }

  /**
   * Sends the details already kept to Route, so nobody types them again: once
   * keys exist on a deployment where creators submitted without them, or after
   * Route did not answer. Only a submission that is still waiting for Route.
   */
  async connectMine(): Promise<CreatorKyc> {
    await this.connect(requireContext());
    return this.mine();
  }

  private async connect(ctx: RequestContext): Promise<void> {
    const facts = await this.db.mutateAsTenant(ctx, async (client, audit) => {
      const row = await kycRow(client, true);
      if (!row) throw new NotFoundException('That creator has not submitted KYC.');
      if (row.state !== 'submitted') {
        throw new ConflictException({
          message: `Only a submitted KYC is sent to Route; this one is ${row.state}.`,
          code: 'creator_kyc_not_submitted',
        });
      }
      if (!row.details_sealed) {
        throw new ConflictException({
          message: 'These details were submitted before they were kept here. Submit them once more.',
          code: 'creator_kyc_details_not_kept',
        });
      }
      await client.query('UPDATE creator_kyc SET route_error = NULL WHERE id = $1', [row.id]).catch(refusal);
      audit({
        action: 'creator_kyc.route_resent',
        entityType: 'creator_kyc',
        entityId: row.id,
        branchId: row.branch_id,
        summary: `Kept details for revision ${row.revision} sent to Route`,
      });
      const { rows: who } = await client.query<{ phone: string; state_name: string }>(
        `SELECT t.creator_phone AS phone, gst_state_name(p.state_code) AS state_name
           FROM creator_profile p JOIN tenant t ON t.id = p.tenant_id`,
      );
      return { row, phone: who[0]?.phone ?? '', stateName: who[0]?.state_name ?? '' };
    });
    const kept = openKycDetails(facts.row.details_sealed!, ctx.tenantId);
    await this.onboard(
      ctx,
      facts.row,
      {
        legalName: facts.row.legal_name!,
        pan: kept.pan,
        ifsc: facts.row.bank_ifsc!,
        accountNumber: kept.accountNumber,
        email: kept.email,
        address: kept.address,
      },
      facts.phone,
      facts.stateName,
    );
  }

  /**
   * Route's four steps, each skipped if an earlier attempt finished it. The
   * settlement account is always sent: it is how a bank change reaches Route.
   */
  private async onboard(
    me: RequestContext,
    row: KycRow,
    body: SubmitCreatorKyc,
    phone: string,
    stateName: string,
  ): Promise<void> {
    let account = row.route_account_id;
    let stakeholder = row.route_stakeholder_id;
    let product = row.route_product_id;
    try {
      if (!account) {
        const made = await this.razorpay.createLinkedAccount({
          referenceId: row.id,
          email: body.email,
          phone,
          legalName: body.legalName,
          pan: body.pan,
          address: { ...body.address, state: stateName },
        });
        account = made.id;
        await this.record(me, { route_account_id: account }, {
          action: 'creator_kyc.route_account_opened',
          summary: `Route linked account ${account} opened`,
        });
      }
      if (!stakeholder) {
        const made = await this.razorpay.createStakeholder(account, {
          name: body.legalName,
          email: body.email,
          pan: body.pan,
        });
        stakeholder = made.id;
        await this.record(me, { route_stakeholder_id: stakeholder }, {
          action: 'creator_kyc.route_stakeholder_added',
          summary: `Stakeholder added to ${account}`,
        });
      }
      if (!product) {
        const made = await this.razorpay.requestRouteProduct(account);
        product = made.id;
        await this.record(me, { route_product_id: product, route_status: statusWord(made.activation_status) }, {
          action: 'creator_kyc.route_product_requested',
          summary: `Route requested for ${account}`,
        });
      }
      const settled = await this.razorpay.setSettlementAccount(account, product, {
        accountNumber: body.accountNumber,
        ifsc: body.ifsc,
        beneficiaryName: body.legalName,
      });
      const status = statusWord(settled.activation_status) ?? 'under_review';
      await this.record(me, { route_status: status }, {
        action: 'creator_kyc.route_settlement_set',
        summary: `Settlement account ${body.ifsc} ****${body.accountNumber.slice(-4)} sent to Route: ${status}`,
      });
    } catch (error) {
      const said =
        error instanceof RazorpayError
          ? `Route refused: ${error.detail}`
          : error instanceof RazorpayUnavailableError
            ? `Route did not answer: ${error.detail}`
            : error instanceof HttpException && error.getStatus() === 501
              ? 'Route is not configured on this deployment'
              : null;
      if (said) {
        await this.record(me, { route_error: scrub(said) }, {
          action: 'creator_kyc.route_failed',
          summary: scrub(said),
        });
      }
      if (error instanceof RazorpayUnavailableError) {
        throw new ServiceUnavailableException(
          'Route did not answer. Your details are kept as submitted; submit again in a moment - it is safe ' +
            'and resumes where this stopped.',
        );
      }
      if (error instanceof RazorpayError) {
        throw new BadGatewayException(
          `Route refused the linked account: ${error.detail}. Correct the details and submit again.`,
        );
      }
      // No keys on this deployment: the submission stands, with the reason on
      // it, so everything before payouts can be used. Nothing reached Route,
      // so submitting once keys exist opens the account.
      if (said === 'Route is not configured on this deployment') return;
      throw error;
    }
  }

  /** One Route step's result, in the creator's tenant, audited, then the queue. */
  private async record(
    me: RequestContext,
    patch: Partial<Pick<KycRow, 'route_account_id' | 'route_stakeholder_id' | 'route_product_id' | 'route_status' | 'route_error'>>,
    event: Pick<AuditEvent, 'action' | 'summary'>,
  ): Promise<void> {
    const columns = Object.keys(patch);
    await this.db.mutateAsTenant(me, async (client, audit) => {
      const { rows } = await client
        .query<{ id: string; branch_id: string }>(
          `UPDATE creator_kyc SET ${columns.map((c, i) => `${c} = $${i + 1}`).join(', ')}
            RETURNING id, branch_id`,
          columns.map((c) => patch[c as keyof typeof patch] ?? null),
        )
        .catch(refusal);
      audit({ ...event, entityType: 'creator_kyc', entityId: rows[0]?.id, branchId: rows[0]?.branch_id, after: patch });
    });
    await this.syncQueue(me.tenantId, null);
  }

  // ---------------------------------------------------------- the platform

  async queue(state: CreatorKycState | undefined): Promise<CreatorKycReview[]> {
    const rows = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<ReviewRow>(
        `SELECT * FROM creator_kyc_review WHERE state = $1 ORDER BY submitted_at NULLS LAST, id LIMIT 500`,
        [state ?? 'submitted'],
      );
      return rows;
    });
    return rows.map(toReview);
  }

  async review(id: string): Promise<CreatorKycReview> {
    const row = await this.db.withCurrentTenant((client) => reviewRow(client, id));
    if (!row) throw new NotFoundException('No such creator in the KYC queue.');
    return toReview(row);
  }

  /**
   * Approve, ask for information, reject or suspend. The creator's tenant
   * first - the state, the payout account, the creator's own audit row -
   * then the platform's copy and the operator's audit row.
   *
   * Safe to repeat: a decision that already holds is recorded as a replay and
   * changes nothing. A decision about a submission older than the creator's
   * newest is refused as stale.
   */
  async decide(id: string, body: CreatorKycDecision): Promise<CreatorKycReview> {
    const me = requireContext();
    const rule = DECISIONS[body.decision];
    const reason = body.reason?.trim() || null;
    if (rule.reason && !reason) {
      throw new UnprocessableEntityException(`To ${body.decision.replaceAll('_', ' ')} needs a reason the creator can read.`);
    }
    if (rule.revision && body.revision === undefined) {
      throw new UnprocessableEntityException('Name the revision you reviewed.');
    }
    const review = await this.review(id);
    const label = `${me.actorLabel ?? 'An operator'} (platform)`;

    const outcome = await this.db.mutateAsTenant(
      { tenantId: review.creatorTenantId, actorLabel: `Realtime Schools: ${label}`, requestId: currentRequestId() },
      async (client, audit) => {
        const before = await kycRow(client, true);
        if (!before) throw new NotFoundException('That creator has not submitted KYC.');
        if (before.state === rule.to) {
          audit({
            action: 'creator_kyc.decision_replayed',
            entityType: 'creator_kyc',
            entityId: before.id,
            branchId: before.branch_id,
            summary: `${body.decision} again; the KYC already was ${rule.to}`,
          });
          return 'replayed' as const;
        }
        if (rule.revision && body.revision !== before.revision) {
          throw new ConflictException({
            message: `The creator submitted again (revision ${before.revision}). Review the newer submission.`,
            code: 'creator_kyc_stale',
          });
        }
        if (!rule.from.includes(before.state)) {
          throw new ConflictException(`A creator’s KYC cannot go from ${before.state} to ${rule.to}.`);
        }
        if (rule.to === 'active' && (before.route_status !== 'activated' || !before.route_account_id)) {
          throw new UnprocessableEntityException({
            message:
              'Route has not activated this creator’s linked account yet ' +
              `(${before.route_status ?? 'no answer from Route'}). Approve once it has.`,
            code: 'creator_kyc_route_not_active',
          });
        }
        const { rows } = await client
          .query<KycRow>(
            `UPDATE creator_kyc
                SET state = $1, reason = $2, state_changed_by = $3, state_changed_by_label = $4
              WHERE id = $5 RETURNING *`,
            [rule.to, reason, me.userId ?? null, label, before.id],
          )
          .catch(refusal);
        const row = rows[0]!;
        const payout = await payoutFollows(client, row);
        audit({
          action: `creator_kyc.${rule.to}`,
          entityType: 'creator_kyc',
          entityId: row.id,
          branchId: row.branch_id,
          summary: `KYC ${before.state} to ${rule.to}, by Realtime Schools`,
          reason: reason ?? undefined,
          before: { state: before.state },
          after: { state: rule.to, revision: row.revision, payoutAccount: payout },
        });
        return 'applied' as const;
      },
    );

    await this.syncQueue(review.creatorTenantId, {
      action: outcome === 'replayed' ? 'creator_kyc.decision_replayed' : `creator_kyc.${body.decision}`,
      entityType: 'creator_kyc_review',
      entityId: review.id,
      summary: `${review.displayName}: ${body.decision.replaceAll('_', ' ')}${outcome === 'replayed' ? ' (already so)' : ''}`,
      reason: reason ?? undefined,
      before: { state: review.state, revision: review.revision },
    });
    return this.review(id);
  }

  /** A reviewer sends a creator's kept details to Route for them; see connectMine. */
  async connectFor(id: string): Promise<CreatorKycReview> {
    const me = requireContext();
    const review = await this.review(id);
    const label = `${me.actorLabel ?? 'An operator'} (platform)`;
    await this.connect({ tenantId: review.creatorTenantId, actorLabel: `Realtime Schools: ${label}`, requestId: currentRequestId() });
    await this.syncQueue(review.creatorTenantId, {
      action: 'creator_kyc.route_resent',
      entityType: 'creator_kyc_review',
      entityId: review.id,
      summary: `${review.displayName}: kept details sent to Route`,
    });
    return this.review(id);
  }

  /**
   * The whole PAN, account number, email and address, for a reviewer. Audited
   * before anything is opened, in the creator's trail (so they can see who
   * looked) and in the platform's. The audit names the reader, never the values.
   */
  async reveal(id: string): Promise<CreatorKycDetails> {
    const me = requireContext();
    const review = await this.review(id);
    const label = `${me.actorLabel ?? 'An operator'} (platform)`;
    const row = await this.db.mutateAsTenant(
      { tenantId: review.creatorTenantId, actorLabel: `Realtime Schools: ${label}`, requestId: currentRequestId() },
      async (client, audit) => {
        const row = await kycRow(client);
        if (!row) throw new NotFoundException('That creator has not submitted KYC.');
        if (!row.details_sealed) {
          throw new ConflictException({
            message: 'These details were submitted before they were kept here. The creator must submit once more.',
            code: 'creator_kyc_details_not_kept',
          });
        }
        audit({
          action: 'creator_kyc.details_revealed',
          entityType: 'creator_kyc',
          entityId: row.id,
          branchId: row.branch_id,
          summary: `Whole PAN and bank account of revision ${row.revision} shown to ${label}`,
        });
        return row;
      },
    );
    await this.syncQueue(review.creatorTenantId, {
      action: 'creator_kyc.details_revealed',
      entityType: 'creator_kyc_review',
      entityId: review.id,
      summary: `${review.displayName}: whole PAN and bank account shown`,
    });
    const kept = openKycDetails(row.details_sealed!, review.creatorTenantId);
    return {
      revision: row.revision,
      legalName: row.legal_name ?? '',
      pan: kept.pan,
      accountNumber: kept.accountNumber,
      ifsc: row.bank_ifsc ?? '',
      email: kept.email,
      address: kept.address,
    };
  }

  // ------------------------------------------------------------ Route's word

  /**
   * A Route webhook about a linked account: `account.*` or `product.route.*`.
   * The signature is the controller's. The creator is found through the
   * platform's queue by the account id we recorded - never by anything else
   * the payload says - and the account must match the creator's own row.
   *
   * Replay-safe: an event older than the newest one applied (or than the
   * creator's latest submission) changes nothing, and the same event twice
   * finds nothing left to change.
   */
  async applyWebhook(event: RouteAccountEvent): Promise<'applied' | 'ignored' | 'unknown'> {
    const word = statusWord(event.event.split('.').pop());
    if (!word || !(word in ROUTE_EVENTS)) return 'ignored';
    const accountId =
      event.payload?.account?.entity?.id ?? event.payload?.merchant_product?.entity?.merchant_id ?? event.account_id;
    if (!accountId || !/^acc_[A-Za-z0-9]{6,32}$/.test(accountId)) return 'ignored';

    const platformId = await this.db.platformTenantId();
    if (!platformId) return 'unknown';
    const creatorTenantId = await this.db.withTenant(platformId, async (client) => {
      const { rows } = await client.query<{ creator_tenant_id: string }>(
        'SELECT creator_tenant_id FROM creator_kyc_review WHERE route_account_id = $1',
        [accountId],
      );
      return rows[0]?.creator_tenant_id ?? null;
    });
    if (!creatorTenantId) {
      this.logger.warn(`Route ${event.event} for an account no creator has: ${accountId}`);
      return 'unknown';
    }

    const at = Number.isSafeInteger(event.created_at) ? new Date((event.created_at as number) * 1000) : new Date();
    const move = ROUTE_EVENTS[word] ?? null;
    const reason = move ? routeReason(word, event) : null;

    const outcome = await this.db.mutateAsTenant(
      { tenantId: creatorTenantId, actorLabel: 'Razorpay webhook', requestId: currentRequestId() },
      async (client, audit) => {
        const before = await kycRow(client, true);
        if (!before || before.route_account_id !== accountId) {
          audit({
            action: 'creator_kyc.webhook_unmatched',
            entityType: 'creator_kyc',
            entityId: before?.id,
            summary: `Route ${event.event} for ${accountId}, which is not this creator's account`,
          });
          return 'unknown' as const;
        }
        if (before.route_event_at && at.getTime() < before.route_event_at.getTime()) {
          audit({
            action: 'creator_kyc.webhook_stale',
            entityType: 'creator_kyc',
            entityId: before.id,
            branchId: before.branch_id,
            summary: `Route ${event.event} from before the latest submission or event; ignored`,
          });
          return 'ignored' as const;
        }
        const to = move && move.from.includes(before.state) ? move.to : before.state;
        if (before.route_status === word && to === before.state) {
          audit({
            action: 'creator_kyc.webhook_replayed',
            entityType: 'creator_kyc',
            entityId: before.id,
            branchId: before.branch_id,
            summary: `Route ${event.event} again; nothing to change`,
          });
          return 'ignored' as const;
        }
        const moved = to !== before.state;
        const { rows } = await client
          .query<KycRow>(
            `UPDATE creator_kyc
                SET route_status = $1, route_event_at = greatest(route_event_at, $2::timestamptz),
                    state = $3, reason = CASE WHEN $4 THEN $5 ELSE reason END,
                    state_changed_by = CASE WHEN $4 THEN NULL ELSE state_changed_by END,
                    state_changed_by_label = CASE WHEN $4 THEN $6 ELSE state_changed_by_label END
              WHERE id = $7 RETURNING *`,
            [word, at, to, moved, reason, ROUTE_LABEL, before.id],
          )
          .catch(refusal);
        const row = rows[0]!;
        const payout = moved ? await payoutFollows(client, row) : undefined;
        audit({
          action: `creator_kyc.route_${word}`,
          entityType: 'creator_kyc',
          entityId: row.id,
          branchId: row.branch_id,
          summary: moved ? `Route: ${word}; KYC ${before.state} to ${to}` : `Route: ${word}`,
          reason: moved ? (reason ?? undefined) : undefined,
          before: { state: before.state, routeStatus: before.route_status },
          after: { state: to, routeStatus: word, ...(payout ? { payoutAccount: payout } : {}) },
        });
        return 'applied' as const;
      },
    );
    if (outcome === 'applied') await this.syncQueue(creatorTenantId, null);
    return outcome;
  }

  // ---------------------------------------------------------- the queue copy

  /**
   * Writes the platform's copy from the creator's row. Idempotent: it always
   * copies the truth, so a copy that failed once is repaired by the next.
   * `event` is the operator's own act, when there is one; otherwise the copy
   * is recorded as the platform's bookkeeping.
   */
  private async syncQueue(creatorTenantId: string, event: AuditEvent | null): Promise<void> {
    const platformId = await this.db.platformTenantId();
    if (!platformId) {
      this.logger.warn('No platform tenant: the creator KYC queue was not updated.');
      return;
    }
    const facts = await this.db.withTenant(creatorTenantId, async (client) => {
      const { rows } = await client.query<KycRow & { display_name: string; state_code: string }>(
        `SELECT k.*, p.display_name, p.state_code
           FROM creator_kyc k JOIN creator_profile p ON p.tenant_id = k.tenant_id`,
      );
      return rows[0] ?? null;
    });
    if (!facts) return;

    const caller = currentContext();
    const context: RequestContext =
      caller?.tenantId === platformId
        ? caller
        : { tenantId: platformId, actorLabel: 'Creator KYC', requestId: currentRequestId() };
    await this.db.mutateAsTenant(context, async (client, audit) => {
      const branchId = await platformBranch(client, audit);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO creator_kyc_review
           (tenant_id, branch_id, creator_tenant_id, display_name, legal_name, state_code, state, revision,
            pan_masked, bank_ifsc, bank_account_last4, route_account_id, route_status, route_error, reason,
            submitted_at, state_changed_at)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         ON CONFLICT (tenant_id, creator_tenant_id) DO UPDATE
            SET display_name = excluded.display_name, legal_name = excluded.legal_name,
                state_code = excluded.state_code, state = excluded.state, revision = excluded.revision,
                pan_masked = excluded.pan_masked, bank_ifsc = excluded.bank_ifsc,
                bank_account_last4 = excluded.bank_account_last4,
                route_account_id = excluded.route_account_id, route_status = excluded.route_status,
                route_error = excluded.route_error, reason = excluded.reason,
                submitted_at = excluded.submitted_at, state_changed_at = excluded.state_changed_at
         RETURNING id`,
        [
          branchId,
          creatorTenantId,
          facts.display_name,
          facts.legal_name,
          facts.state_code,
          facts.state,
          facts.revision,
          facts.pan_masked,
          facts.bank_ifsc,
          facts.bank_account_last4,
          facts.route_account_id,
          facts.route_status,
          facts.route_error,
          facts.reason,
          facts.submitted_at,
          facts.state_changed_at,
        ],
      );
      audit(
        event
          ? { ...event, branchId, after: { state: facts.state, revision: facts.revision } }
          : {
              action: 'creator_kyc_review.synced',
              entityType: 'creator_kyc_review',
              entityId: rows[0]?.id,
              branchId,
              summary: `${facts.display_name}: KYC ${facts.state}, Route ${facts.route_status ?? 'not yet'}`,
              after: { state: facts.state, revision: facts.revision, routeStatus: facts.route_status },
            },
      );
    });
  }
}

// ------------------------------------------------------------------ helpers

function requireContext(): RequestContext {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context;
}

async function profileOf(client: PoolClient): Promise<{ id: string; branch_id: string }> {
  const { rows } = await client.query<{ id: string; branch_id: string }>('SELECT id, branch_id FROM creator_profile');
  const row = rows[0];
  if (!row) throw new NotFoundException('No creator profile here: KYC is a creator’s.');
  return row;
}

async function kycRow(client: PoolClient, lock = false): Promise<KycRow | null> {
  const { rows } = await client.query<KycRow>(`SELECT * FROM creator_kyc ${lock ? 'FOR UPDATE' : ''}`);
  return rows[0] ?? null;
}

async function reviewRow(client: PoolClient, id: string): Promise<ReviewRow | null> {
  const { rows } = await client.query<ReviewRow>('SELECT * FROM creator_kyc_review WHERE id = $1', [id]);
  return rows[0] ?? null;
}

/**
 * The creator's payout account follows their KYC, in the same transaction:
 * active with the linked account their KYC names while active, otherwise
 * pending (on its way back) or suspended. collectingDestination reads it for
 * every checkout; 0160's trigger refuses an active one any other way.
 */
async function payoutFollows(client: PoolClient, row: KycRow): Promise<string | null> {
  if (row.state === 'active') {
    await client.query(
      `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, account_label, status)
       VALUES (app_current_tenant_id(), 'razorpay', $1, $2, 'active')
       ON CONFLICT (tenant_id) DO UPDATE
          SET provider = 'razorpay', provider_account_ref = excluded.provider_account_ref,
              account_label = excluded.account_label, status = 'active'`,
      [row.route_account_id, `Route linked account, ${row.bank_ifsc} ****${row.bank_account_last4}`],
    );
    return 'active';
  }
  const status = row.state === 'suspended' || row.state === 'rejected' ? 'suspended' : 'pending';
  const { rowCount } = await client.query(
    'UPDATE payout_account SET status = $1 WHERE status IS DISTINCT FROM $1',
    [status],
  );
  return rowCount ? status : null;
}

async function platformBranch(client: PoolClient, audit: AuditRecorder): Promise<string> {
  const find = () =>
    client.query<{ id: string }>(
      `SELECT id FROM branch WHERE tenant_id = app_current_tenant_id()
        ORDER BY (code = 'HQ') DESC, created_at, id LIMIT 1`,
    );
  const found = (await find()).rows[0];
  if (found) return found.id;
  await client.query(
    `INSERT INTO branch (tenant_id, code, name) VALUES (app_current_tenant_id(), 'HQ', 'Platform')
     ON CONFLICT (tenant_id, code) DO NOTHING`,
  );
  const made = (await find()).rows[0]!;
  audit({
    action: 'branch.created',
    entityType: 'branch',
    entityId: made.id,
    branchId: made.id,
    summary: 'The platform’s HQ campus, for the creator KYC queue',
  });
  return made.id;
}

/** Route's word, as the schema takes it: lower-case letters and underscores. */
function statusWord(value: string | undefined | null): string | null {
  const word = value?.trim().toLowerCase();
  return word && /^[a-z_]{1,40}$/.test(word) ? word : null;
}

/** What a creator reads when Route moves them: the fields Route named, never a value. */
function routeReason(word: string, event: RouteAccountEvent): string {
  const asked = (event.payload?.merchant_product?.entity?.requirements ?? [])
    .map((r) => [r.field_reference, r.reason_code].filter(Boolean).join(': '))
    .filter(Boolean)
    .slice(0, 10);
  const lead =
    word === 'needs_clarification'
      ? 'Route asks for more information'
      : word === 'rejected'
        ? 'Route rejected the linked account'
        : 'Route suspended the linked account';
  return scrub(asked.length ? `${lead}: ${asked.join('; ')}` : `${lead}.`);
}

/** The facts an audit row may carry: masked, never the PAN or the account number. */
function publicFacts(row: KycRow): Record<string, unknown> {
  return {
    state: row.state,
    revision: row.revision,
    legalName: row.legal_name,
    panMasked: row.pan_masked,
    bankIfsc: row.bank_ifsc,
    bankAccountLast4: row.bank_account_last4,
  };
}

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function toKyc(row: KycRow | null): CreatorKyc {
  return {
    state: row?.state ?? 'draft',
    canSell: row?.state === 'active',
    revision: row?.revision ?? 0,
    legalName: row?.legal_name ?? null,
    panMasked: row?.pan_masked ?? null,
    bankIfsc: row?.bank_ifsc ?? null,
    bankAccountLast4: row?.bank_account_last4 ?? null,
    routeAccountId: row?.route_account_id ?? null,
    routeStatus: row?.route_status ?? null,
    routeError: row?.route_error ?? null,
    routeSetUp: !!(row?.route_account_id && row.route_stakeholder_id && row.route_product_id && row.route_status),
    reason: row?.reason ?? null,
    submittedAt: iso(row?.submitted_at ?? null),
    activatedAt: iso(row?.activated_at ?? null),
    stateChangedAt: iso(row?.state_changed_at ?? null),
  };
}

function toReview(row: ReviewRow): CreatorKycReview {
  return {
    id: row.id,
    creatorTenantId: row.creator_tenant_id,
    displayName: row.display_name,
    legalName: row.legal_name,
    stateCode: row.state_code,
    state: row.state,
    revision: row.revision,
    panMasked: row.pan_masked,
    bankIfsc: row.bank_ifsc,
    bankAccountLast4: row.bank_account_last4,
    routeAccountId: row.route_account_id,
    routeStatus: row.route_status,
    routeError: row.route_error,
    reason: row.reason,
    submittedAt: iso(row.submitted_at),
    stateChangedAt: iso(row.state_changed_at),
  };
}

/** The database's refusals, as answers rather than 500s. */
function refusal(error: unknown): never {
  const e = error as { code?: string; message?: string; constraint?: string };
  if (e?.code === '23505' && e.constraint === 'creator_kyc_route_account_unique') {
    throw new ConflictException('That Route linked account is already another creator’s.');
  }
  if (e?.code === '23505') throw new ConflictException('That would duplicate an existing record.');
  if (e?.code === '23514') throw new UnprocessableEntityException(e.message ?? 'Refused by a rule.');
  throw error;
}
