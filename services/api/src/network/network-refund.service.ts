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
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { RequestContext } from '../database/tenant-context';
import { PurchasesService } from '../learning/purchases.service';
import type { NetworkRefunded } from '../learning/purchases.service';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import { rupees } from '../finance/finance.service';
import type {
  NetworkRefundDispute,
  NetworkRefundQuery,
  NetworkRefundRequest,
} from './network.dto';
import { NetworkStoreService } from './network-store.service';
import type { PurchaseRow } from './network-store.service';
import { networkRefundDecision } from './refund-policy';

interface RequestRow {
  id: string;
  user_id: string;
  purchase_id: string;
  route: NetworkRefundRequest['route'];
  status: NetworkRefundRequest['status'];
  reason: string;
  policy_refusal: NetworkRefundRequest['policyRefusal'];
  watched_bp: number;
  paid_at: Date;
  refund_until: Date;
  decided_by_label: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  refunded_at: Date | null;
  credit_note_number: string | null;
  attempts: number;
  last_failure: string | null;
  created_at: Date;
  course_title: string;
  seller_name: string;
  seller_tenant_id: string;
  total_paise: string;
}

/**
 * How long a refund may be in flight before asking again may take it over.
 * Longer than the aggregator's deadline, so a slow call is never doubled -
 * and doubling is safe anyway: the seller's order is locked and refunded
 * once.
 */
const STALE_REFUNDING = "interval '2 minutes'";

/**
 * A network buyer's money back (S3-API-51, ADR-0014, owner decision C7).
 *
 * Inside the promise the purchase was sold with - refund_days from paying,
 * under refund_watch_limit_bp watched, both copied onto the purchase - a
 * request is refunded at once, through the seller's own refund path, as the
 * seller. Outside it the request is a dispute, and Realtime Schools decides it,
 * with a permission cell on the platform tenant (network_disputes), never
 * the seller.
 *
 * Every step is one transaction in one tenant, audited there - the shape
 * ADR-0014 settled:
 *
 *   1. open tenant: the request is written, claiming the purchase. A second
 *      request finds it and is refused, so a double press is one refund.
 *   2. seller's tenant: the aggregator is asked to refund, then the payment,
 *      order, seat and credit note are written - one commit, or nothing if
 *      the aggregator refuses (PurchasesService.refundForNetwork).
 *   3. open tenant: the request and the purchase are marked refunded, with
 *      the seller's credit note.
 *
 * If step 2 fails, step 3 records the failure instead and the money is where
 * it was. If the process dies between 2 and 3, the purchase's reconciliation
 * reads the refund at the seller and finishes the request.
 *
 * Funds never rest with the platform: the refund comes out of the seller's
 * linked account (reverse_all), which is the only place the money went.
 */
@Injectable()
export class NetworkRefundService {
  private readonly logger = new Logger(NetworkRefundService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly store: NetworkStoreService,
    private readonly purchases: PurchasesService,
  ) {}

  // -------------------------------------------------------- the learner

  /** This learner's request on one of their purchases, if they made one. */
  async mine(userId: string, purchaseId: string): Promise<NetworkRefundRequest> {
    const purchase = await this.store.own(userId, purchaseId);
    if (!purchase) throw new NotFoundException('No such purchase.');
    const row = await this.requestFor(purchase.id);
    if (!row) throw new NotFoundException('No refund has been asked for on this purchase.');
    return toRequest(row);
  }

  /**
   * Asks for the money back.
   *
   * Inside the promise: refunded now, and the answer says refunded. Outside
   * it: a dispute is opened for Realtime Schools, and the answer says open. Either
   * way exactly one request per purchase; another is a 409.
   */
  async ask(userId: string, purchaseId: string, reason: string): Promise<NetworkRefundRequest> {
    const { branchId } = await this.open.ids();
    // Brought up to date with the seller first: a purchase the seller has
    // refunded already is not refunded twice.
    const purchase = await this.store.own(userId, purchaseId);
    if (!purchase) throw new NotFoundException('No such purchase.');

    const existing = await this.requestFor(purchase.id);
    if (existing) {
      const retry = await this.retryable(existing);
      if (!retry) throw alreadyAsked(existing);
    } else {
      if (purchase.status === 'refunded') throw new ConflictException('That purchase has already been refunded.');
      if (purchase.status !== 'paid' || !purchase.paid_at) {
        throw new UnprocessableEntityException('That purchase was never paid for, so there is nothing to refund.');
      }
    }

    const decision = networkRefundDecision({
      status: purchase.status,
      paidAt: purchase.paid_at,
      refundDays: purchase.refund_days,
      watchLimitBp: purchase.refund_watch_limit_bp,
      watchedBp: purchase.watched_bp,
    });
    const until =
      decision.until ??
      new Date((purchase.paid_at ?? new Date()).getTime() + purchase.refund_days * 24 * 60 * 60 * 1000);
    const words = reason.trim();

    // ------------------------------------------------ 1. claim, in the open tenant
    const claimed = await this.db.mutate(async (client, audit) => {
      if (existing) {
        // A policy refund that failed, or stalled, is taken up again.
        const { rows } = await client.query<{ id: string }>(
          `UPDATE network_refund_request
              SET status = 'refunding', attempts = attempts + 1
            WHERE id = $1 AND route = 'policy'
              AND (status = 'failed' OR (status = 'refunding' AND updated_at < now() - ${STALE_REFUNDING}))
            RETURNING id`,
          [existing.id],
        );
        if (!rows[0]) throw alreadyAsked(existing);
        audit({
          action: 'network_refund.retried',
          entityType: 'network_refund_request',
          entityId: existing.id,
          branchId,
          summary: `Asked again for the refund of "${purchase.course_title}"`,
          before: { status: existing.status, lastFailure: existing.last_failure },
        });
        return { id: existing.id, route: 'policy' as const };
      }

      const route = decision.allowed ? 'policy' : 'dispute';
      const refusal = decision.allowed ? null : decision.reason;
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO network_refund_request
           (tenant_id, branch_id, user_id, purchase_id, route, status, reason, policy_refusal,
            watched_bp, paid_at, refund_until, attempts)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (tenant_id, purchase_id) DO NOTHING
         RETURNING id`,
        [
          branchId,
          userId,
          purchase.id,
          route,
          route === 'policy' ? 'refunding' : 'open',
          words,
          refusal,
          purchase.watched_bp,
          purchase.paid_at,
          until,
          route === 'policy' ? 1 : 0,
        ],
      );
      // Two presses at once: the other one is the request.
      if (!rows[0]) throw new ConflictException('A refund has already been asked for on this purchase.');
      audit({
        action: route === 'policy' ? 'network_refund.requested' : 'network_refund.disputed',
        entityType: 'network_refund_request',
        entityId: rows[0].id,
        branchId,
        reason: words,
        summary:
          route === 'policy'
            ? `Refund of "${purchase.course_title}" asked for, inside the promise`
            : `Refund of "${purchase.course_title}" asked for outside the promise ` +
              `(${refusal}); for Realtime Schools to decide`,
        after: {
          route,
          purchaseId: purchase.id,
          watchedBp: purchase.watched_bp,
          refundUntil: until.toISOString(),
          policyRefusal: refusal,
        },
      });
      return { id: rows[0].id, route };
    });

    if (claimed.route === 'policy') {
      await this.refund(claimed.id, purchase, {
        reason:
          `Network refund promise: within ${purchase.refund_days} days of paying, ` +
          `under ${purchase.refund_watch_limit_bp / 100}% watched`,
        actorLabel: 'Realtime Schools (network refund promise)',
        onFailure: 'failed',
      });
    }

    const row = await this.requestFor(purchase.id);
    if (!row) throw new NotFoundException('No such purchase.');
    return toRequest(row);
  }

  // ------------------------------------------------------- the platform

  /** The disputes, oldest first: the order a queue is worked in. */
  async disputes(query: NetworkRefundQuery): Promise<NetworkRefundDispute[]> {
    const { tenantId } = await this.open.ids();
    const status = query.status ?? 'open';
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<RequestRow>(
        `${REQUEST_SELECT} WHERE r.route = 'dispute' AND r.status = $1 ORDER BY r.created_at, r.id LIMIT 200`,
        [status],
      );
      return rows;
    });
    return rows.map(toDispute);
  }

  /**
   * Realtime Schools refunds a dispute: the seller's refund path, as the seller,
   * with the decision recorded in the open tenant and in our own trail.
   */
  async approve(requestId: string, note: string | undefined): Promise<NetworkRefundDispute> {
    const operator = requireOperator();
    const label = operator.actorLabel ?? 'Realtime Schools';
    const row = await this.dispute(requestId);
    const purchase = await this.store.own(row.user_id, row.purchase_id);
    if (!purchase) throw new NotFoundException('No such dispute.');

    const open = await this.open.ids();
    await this.db.mutateAsTenant(
      { tenantId: open.tenantId, actorLabel: label, requestId: currentRequestId() },
      async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `UPDATE network_refund_request
              SET status = 'refunding', attempts = attempts + 1,
                  decided_by_user_id = $2, decided_by_label = $3, decided_at = now(),
                  decision_note = coalesce($4, decision_note)
            WHERE id = $1 AND route = 'dispute'
              AND (status = 'open' OR (status = 'refunding' AND updated_at < now() - ${STALE_REFUNDING}))
            RETURNING id`,
          [row.id, operator.userId, label, note?.trim() ?? null],
        );
        if (!rows[0]) throw decided(await this.dispute(requestId));
        audit({
          action: 'network_refund.dispute_approved',
          entityType: 'network_refund_request',
          entityId: row.id,
          branchId: open.branchId,
          reason: note,
          summary: `Realtime Schools refunds "${row.course_title}" from ${row.seller_name} on a dispute`,
          after: { decidedBy: label },
        });
      },
    );

    await this.refund(row.id, purchase, {
      reason: 'Refunded on Realtime Schools’s decision of a refund dispute',
      actorLabel: `Realtime Schools refund dispute: ${label}`,
      onFailure: 'open',
    });

    await this.platformTrail(
      'network_refund.dispute_approved',
      row,
      `Refunded "${row.course_title}" from ${row.seller_name} on a dispute`,
      note,
    );
    return toDispute(await this.dispute(requestId));
  }

  /** Realtime Schools turns a dispute down, saying why; the learner reads the note. */
  async decline(requestId: string, note: string | undefined): Promise<NetworkRefundDispute> {
    const operator = requireOperator();
    const label = operator.actorLabel ?? 'Realtime Schools';
    const words = note?.trim();
    if (!words || words.length < 3) {
      throw new UnprocessableEntityException('Say why: declining a refund needs a note the learner will read.');
    }
    const row = await this.dispute(requestId);

    const open = await this.open.ids();
    await this.db.mutateAsTenant(
      { tenantId: open.tenantId, actorLabel: label, requestId: currentRequestId() },
      async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `UPDATE network_refund_request
              SET status = 'declined', decided_by_user_id = $2, decided_by_label = $3,
                  decided_at = now(), decision_note = $4
            WHERE id = $1 AND route = 'dispute' AND status = 'open'
            RETURNING id`,
          [row.id, operator.userId, label, words],
        );
        if (!rows[0]) throw decided(await this.dispute(requestId));
        audit({
          action: 'network_refund.dispute_declined',
          entityType: 'network_refund_request',
          entityId: row.id,
          branchId: open.branchId,
          reason: words,
          summary: `Realtime Schools declined the refund of "${row.course_title}" from ${row.seller_name}`,
          after: { decidedBy: label },
        });
      },
    );

    await this.platformTrail(
      'network_refund.dispute_declined',
      row,
      `Declined a refund of "${row.course_title}" from ${row.seller_name}`,
      words,
    );
    return toDispute(await this.dispute(requestId));
  }

  // ------------------------------------------------------------ helpers

  /**
   * Steps 2 and 3: the seller's refund, then the open tenant's record of it.
   *
   * A refusal or a silence from the aggregator changes nothing at the seller
   * (its transaction rolls back) and is written here as the request's last
   * failure: a policy request is left failed for the learner to ask again, a
   * dispute goes back to the queue. The error is then passed on as it was.
   */
  private async refund(
    requestId: string,
    purchase: PurchaseRow,
    how: { reason: string; actorLabel: string; onFailure: 'failed' | 'open' },
  ): Promise<void> {
    const { tenantId, branchId } = await this.open.ids();
    const recorder: RequestContext = currentContext()?.tenantId === tenantId
      ? (currentContext() as RequestContext)
      : { tenantId, actorLabel: how.actorLabel, requestId: currentRequestId() };

    let done: NetworkRefunded;
    try {
      done = await this.purchases.refundForNetwork({
        sellerTenantId: purchase.seller_tenant_id,
        orderId: purchase.seller_order_id,
        buyerRef: purchase.buyer_ref,
        reason: how.reason,
        actorLabel: how.actorLabel,
        requestId: currentRequestId(),
      });
    } catch (error) {
      const failure = failureWords(error);
      await this.db
        .mutateAsTenant(recorder, async (client, audit) => {
          await client.query(
            `UPDATE network_refund_request SET status = $2, last_failure = $3
              WHERE id = $1 AND status = 'refunding'`,
            [requestId, how.onFailure, failure],
          );
          audit({
            action: 'network_refund.failed',
            entityType: 'network_refund_request',
            entityId: requestId,
            branchId,
            summary: `The refund of "${purchase.course_title}" did not go through: ${failure}`,
            after: { status: how.onFailure },
          });
        })
        .catch((recordError: unknown) =>
          this.logger.error(`Could not record a failed refund on ${requestId}: ${(recordError as Error).message}`),
        );
      throw error;
    }

    await this.db.mutateAsTenant(recorder, async (client, audit) => {
      await this.markRefunded(client, requestId, purchase.id, done);
      audit({
        action: 'network_refund.refunded',
        entityType: 'network_refund_request',
        entityId: requestId,
        branchId,
        summary:
          `${rupees(Number(purchase.total_paise))} refunded for "${purchase.course_title}" by ` +
          `${purchase.seller_name}; credit note ${done.creditNoteNumber ?? 'none'}`,
        after: {
          creditNoteNumber: done.creditNoteNumber,
          providerRefundRef: done.providerRefundRef,
          alreadyRefundedBySeller: !done.refunded,
        },
      });
      audit({
        action: 'network_purchase.refunded',
        entityType: 'network_purchase',
        entityId: purchase.id,
        branchId,
        summary: `"${purchase.course_title}" is refunded at ${purchase.seller_name}`,
        before: { status: purchase.status },
        after: { status: 'refunded', creditNoteNumber: done.creditNoteNumber },
      });
    });
  }

  private async markRefunded(
    client: PoolClient,
    requestId: string,
    purchaseId: string,
    done: NetworkRefunded,
  ): Promise<void> {
    await client.query(
      `UPDATE network_refund_request
          SET status = 'refunded', refunded_at = $2, last_failure = NULL,
              provider_refund_ref = coalesce(provider_refund_ref, $3),
              credit_note_number = coalesce(credit_note_number, $4)
        WHERE id = $1 AND status IN ('refunding', 'open', 'failed')`,
      [requestId, done.refundedAt, done.providerRefundRef, done.creditNoteNumber],
    );
    await client.query(
      `UPDATE network_purchase
          SET status = 'refunded', refunded_at = $2, credit_note_number = coalesce(credit_note_number, $3)
        WHERE id = $1 AND status = 'paid'`,
      [purchaseId, done.refundedAt, done.creditNoteNumber],
    );
  }

  /** A policy request whose last attempt failed or stalled may be asked again. */
  private async retryable(row: RequestRow): Promise<boolean> {
    if (row.route !== 'policy') return false;
    if (row.status === 'failed') return true;
    if (row.status !== 'refunding') return false;
    const { tenantId } = await this.open.ids();
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ stale: boolean }>(
        `SELECT updated_at < now() - ${STALE_REFUNDING} AS stale FROM network_refund_request WHERE id = $1`,
        [row.id],
      );
      return rows[0]?.stale === true;
    });
  }

  private async requestFor(purchaseId: string): Promise<RequestRow | undefined> {
    const { tenantId } = await this.open.ids();
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<RequestRow>(`${REQUEST_SELECT} WHERE r.purchase_id = $1`, [purchaseId]);
      return rows[0];
    });
  }

  private async dispute(requestId: string): Promise<RequestRow> {
    const { tenantId } = await this.open.ids();
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<RequestRow>(
        `${REQUEST_SELECT} WHERE r.id = $1 AND r.route = 'dispute'`,
        [requestId],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such dispute.');
    return row;
  }

  /** Our own trail, in the platform tenant: who at Realtime Schools decided what. */
  private async platformTrail(action: string, row: RequestRow, summary: string, note: string | undefined) {
    await this.db.mutate((_client, audit) => {
      audit({
        action,
        entityType: 'network_refund_request',
        entityId: row.id,
        reason: note,
        summary,
        after: { sellerTenantId: row.seller_tenant_id, totalPaise: Number(row.total_paise) },
      });
      return Promise.resolve();
    });
  }
}

const REQUEST_SELECT = `
  SELECT r.id, r.user_id, r.purchase_id, r.route, r.status, r.reason, r.policy_refusal, r.watched_bp,
         r.paid_at, r.refund_until, r.decided_by_label, r.decided_at, r.decision_note, r.refunded_at,
         r.credit_note_number, r.attempts, r.last_failure, r.created_at,
         p.course_title, p.seller_name, p.seller_tenant_id, p.total_paise
    FROM network_refund_request r
    JOIN network_purchase p ON p.id = r.purchase_id`;

function requireOperator(): RequestContext & { userId: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context as RequestContext & { userId: string };
}

function alreadyAsked(row: RequestRow): ConflictException {
  switch (row.status) {
    case 'refunded':
      return new ConflictException('That purchase has already been refunded.');
    case 'open':
      return new ConflictException('A refund has already been asked for, and is with Realtime Schools to decide.');
    case 'declined':
      return new ConflictException('A refund was asked for and declined by Realtime Schools.');
    default:
      return new ConflictException('A refund is already being made on this purchase.');
  }
}

function decided(row: RequestRow): ConflictException {
  return new ConflictException(`That dispute is ${row.status === 'open' ? 'being decided' : row.status} already.`);
}

/** The failure in words, for the request's record. Never the buyer's details. */
function failureWords(error: unknown): string {
  if (error instanceof BadGatewayException || error instanceof ServiceUnavailableException) {
    return error.message.slice(0, 500);
  }
  if (error instanceof HttpException) return error.message.slice(0, 500);
  return 'An unexpected error; nothing was changed at the seller.';
}

function toRequest(row: RequestRow): NetworkRefundRequest {
  return {
    id: row.id,
    purchaseId: row.purchase_id,
    courseTitle: row.course_title,
    sellerName: row.seller_name,
    totalPaise: Number(row.total_paise),
    route: row.route,
    status: row.status,
    reason: row.reason,
    policyRefusal: row.policy_refusal,
    watchedBp: row.watched_bp,
    paidAt: row.paid_at.toISOString(),
    refundUntil: row.refund_until.toISOString(),
    decidedAt: row.decided_at?.toISOString() ?? null,
    decisionNote: row.decision_note,
    refundedAt: row.refunded_at?.toISOString() ?? null,
    creditNoteNumber: row.credit_note_number,
    createdAt: row.created_at.toISOString(),
  };
}

function toDispute(row: RequestRow): NetworkRefundDispute {
  return {
    ...toRequest(row),
    sellerTenantId: row.seller_tenant_id,
    decidedBy: row.decided_by_label,
    attempts: row.attempts,
    lastFailure: row.last_failure,
  };
}
