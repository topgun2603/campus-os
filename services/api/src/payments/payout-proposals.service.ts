import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { isImpersonated } from '../authz/scope.service';
import { DatabaseService } from '../database/database.service';
import type { AuditRecorder } from '../database/audit';
import { currentContext } from '../database/tenant-context';
import { activationStands, refuseActivation, WORD_COLUMNS } from './payout-word';
import type { Heard, WordRow } from './payout-word';
import { SettlementsService, wordAbout, writeAccount } from './settlements.service';
import type { PayoutAccount, PayoutAccountProposal, SetPayoutAccount } from './settlements.dto';

const PROVIDER = 'razorpay';

/** What the school's approvals queue calls one of these. */
export const PROPOSAL_ENTITY = 'payout_account_proposal';

/**
 * A school changes its own payout account, and two people agree to it.
 *
 * S2-PAY-13, the owner's answer of 2026-10-27 (B2). Which linked account a
 * school's fees settle to is the most valuable write in this system: whoever
 * sets it decides where the next parent's money goes. So a school sets it
 * with two people, each holding A on invoicing_payments through a grant that
 * names no scope - the guard decides that, from permission rows, never from a
 * role's name:
 *
 *   one proposes, and nothing changes. Every order keeps naming the account
 *   in force, because `collectingDestination` reads `payout_account` and
 *   nothing here touches it until -
 *
 *   a different one approves. Only then is `payout_account` written, in the
 *   same transaction as the approval and its audit events.
 *
 * The proposer cannot approve their own change; a proposal can be withdrawn;
 * it lapses seven days after it was made; and proposing again replaces the
 * one pending. Platform operators keep their onboarding path - the direct
 * write, from a support session - and are refused here: a proposal is the
 * school's own two-person rule, and an operator is neither person.
 *
 * The other approvers are told twice, in the proposal's own transaction: a
 * `user_notice` each (0097, read at `GET /me/notices`), and an
 * `approval_request` on invoicing_payments, which is what
 * `GET /approvals?waitingOnMe=true` shows a person holding A there. It is
 * decided here and not in the queue, because deciding it means writing the
 * account, and the generic approvals path does not.
 *
 * The database is the floor under every rule above (0096): one pending
 * proposal per school, decided once, and an approval that names its proposer
 * as approver or lands after expiry is refused by a CHECK.
 */
@Injectable()
export class PayoutProposalsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly settlements: SettlementsService,
  ) {}

  /** The pending proposal, if there is one. Lapsed ones read as expired. */
  async pending(): Promise<PayoutAccountProposal | null> {
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT ${COLUMNS} FROM payout_account_proposal p
          WHERE p.state = 'pending'`,
      );
      return rows[0];
    });
    return row ? toProposal(row) : null;
  }

  async propose(body: SetPayoutAccount): Promise<PayoutAccountProposal> {
    refuseSupportSession();
    const { userId, actorLabel } = caller();

    const id = await this.db.mutate(async (client, audit) => {
      await this.lapse(client, audit);

      const { ref: current, status: currentStatus } = await currentAccount(client);
      // The account in force may be proposed only to change its status: making
      // it active is two people's act, as naming it is (S1-API-29).
      if (current === body.providerAccountRef && currentStatus === (body.status ?? 'pending')) {
        throw new ConflictException('That is already the account this school is paid into.');
      }

      // Proposing again replaces the one pending: one question at a time.
      const { rows: replaced } = await client.query<{
        id: string;
        approval_request_id: string | null;
        provider_account_ref: string;
      }>(
        `UPDATE payout_account_proposal
            SET state = 'replaced', decided_by = $1, decided_by_label = $2, decided_at = now()
          WHERE state = 'pending'
          RETURNING id, approval_request_id, provider_account_ref`,
        [userId, actorLabel ?? null],
      );
      for (const old of replaced) {
        await closeQueueEntry(client, old.approval_request_id, 'Replaced by a newer proposal.');
        audit({
          action: 'settlement.account_proposal_replaced',
          entityType: PROPOSAL_ENTITY,
          entityId: old.id,
          summary: `A newer proposal replaced the change to ${old.provider_account_ref}`,
          before: { state: 'pending' },
          after: { state: 'replaced' },
        });
      }

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO payout_account_proposal
           (tenant_id, provider, provider_account_ref, account_label, account_status,
            proposed_by, proposed_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [
          PROVIDER,
          body.providerAccountRef,
          body.accountLabel ?? null,
          body.status ?? 'pending',
          userId,
          actorLabel ?? null,
        ],
      );
      const created = rows[0];
      if (!created) throw new ConflictException('The proposal could not be recorded.');

      /*
       * The other approvers are told through the queue they already read.
       * School-wide (no branch), on invoicing_payments, so it waits on every
       * person holding A there through a grant that names no scope.
       */
      const label = body.accountLabel ?? body.providerAccountRef;
      const { rows: queued } = await client.query<{ id: string }>(
        `INSERT INTO approval_request
           (tenant_id, branch_id, entity_type, entity_id, module, summary, reason,
            requested_by_label)
         VALUES (app_current_tenant_id(), NULL, $1, $2, 'invoicing_payments', $3, $4, $5)
         RETURNING id`,
        [
          PROPOSAL_ENTITY,
          created.id,
          `Change the payout account to ${label}`,
          'A change of the account this school’s fees settle to needs a second approver. ' +
            'Approve or withdraw it on the payout account screen.',
          actorLabel ?? null,
        ],
      );
      await client.query(
        'UPDATE payout_account_proposal SET approval_request_id = $2 WHERE id = $1',
        [created.id, queued[0]?.id ?? null],
      );

      await notifyApprovers(client, audit, {
        proposalId: created.id,
        proposer: userId,
        proposerLabel: actorLabel ?? 'A member of staff',
        label,
      });

      audit({
        action: 'settlement.account_proposed',
        entityType: PROPOSAL_ENTITY,
        entityId: created.id,
        summary: `Proposed: fees settle to ${label}`,
        before: current ? { providerAccountRef: current } : undefined,
        after: {
          providerAccountRef: body.providerAccountRef,
          status: body.status ?? 'pending',
          state: 'pending',
        },
      });
      return created.id;
    });

    return this.read(id);
  }

  /**
   * The second person, and the only path by which a school's own staff
   * change the account.
   *
   * The proposal row is locked first, so of two approvers pressing at once
   * the second waits, then finds it approved and is refused. The account row
   * is locked next, so an order being opened against the old account
   * finishes first (its `FOR SHARE`) and names the account it was opened
   * under.
   *
   * Two people agreeing is still not the aggregator's word (S2-PAY-19): a
   * proposal to make an account active asks Route first, and is approved
   * only if Route says that linked account is activated. Otherwise it is
   * refused and stays pending - propose it as pending instead, and it becomes
   * active by itself when Route activates it.
   */
  async approve(id: string): Promise<PayoutAccount> {
    refuseSupportSession();
    const { userId, actorLabel } = caller();

    // Asked before the transaction, never inside it: a slow aggregator must
    // not hold the account's row lock.
    const asked = await this.read(id);
    const heard =
      asked.state === 'pending' && asked.accountStatus === 'active'
        ? await this.settlements.ask(asked.providerAccountRef)
        : null;

    const outcome = await this.db
      .mutate(async (client, audit): Promise<'approved' | 'lapsed' | Heard> => {
        const proposal = await this.locked(client, id);

        if (proposal.state !== 'pending') {
          throw new ConflictException(`That proposal is already ${proposal.state}.`);
        }
        if (proposal.lapsed) {
          await this.expire(client, audit, proposal);
          return 'lapsed';
        }
        if (proposal.proposed_by === userId) {
          throw new ForbiddenException(
            'You proposed this change, so somebody else who may approve payments must approve it.',
          );
        }

        const { rows } = await client.query<WordRow>(
          `SELECT ${WORD_COLUMNS} FROM payout_account FOR UPDATE`,
        );
        const before = rows[0] ?? null;

        const word = wordAbout(rows[0], proposal.provider_account_ref, heard);
        if (proposal.account_status === 'active') {
          const otherwise = await activationStands(
            client,
            audit,
            rows[0],
            word,
            heard ?? { kind: 'unreachable', detail: 'not asked' },
          );
          if (otherwise) return otherwise;
        }
        await writeAccount(client, {
          ref: proposal.provider_account_ref,
          label: proposal.account_label,
          status: proposal.account_status,
          word,
        });

        await client.query(
          `UPDATE payout_account_proposal
              SET state = 'approved', decided_by = $2, decided_by_label = $3, decided_at = now()
            WHERE id = $1`,
          [id, userId, actorLabel ?? null],
        );
        if (proposal.approval_request_id) {
          await client.query(
            `UPDATE approval_request
                SET status = 'approved', decided_at = now(), decided_by_label = $2,
                    decision_note = 'Approved on the payout account screen.'
              WHERE id = $1 AND status = 'pending'`,
            [proposal.approval_request_id, actorLabel ?? null],
          );
        }

        audit({
          action: 'settlement.account_proposal_approved',
          entityType: PROPOSAL_ENTITY,
          entityId: id,
          summary: `Approved the change proposed by ${proposal.proposed_by_label ?? 'another member of staff'}`,
          before: { state: 'pending' },
          after: { state: 'approved', proposedBy: proposal.proposed_by },
        });
        /*
         * And the change itself, in the same words the direct write uses: the
         * account before and after, because "somebody changed the payout
         * account" is not an audit trail.
         */
        audit({
          action: 'settlement.account_set',
          entityType: 'payout_account',
          summary: `Fees settle to ${proposal.account_label ?? proposal.provider_account_ref}`,
          before: before
            ? { providerAccountRef: before.provider_account_ref, status: before.status }
            : undefined,
          after: {
            providerAccountRef: proposal.provider_account_ref,
            status: proposal.account_status,
            aggregatorStatus: word?.status ?? null,
            proposal: id,
          },
        });
        return 'approved';
      })
      .catch((error: unknown) => {
        // Another school already names this linked account (0053).
        if ((error as { constraint?: string }).constraint === 'payout_account_ref_one_school') {
          throw new ConflictException(
            'That linked account is already recorded for another school. One linked account ' +
              'pays one school; check the id with the aggregator.',
          );
        }
        throw error;
      });

    // Committed as expired, then refused: the lapse is a fact worth keeping.
    if (outcome === 'lapsed') {
      throw new ConflictException(
        'That proposal lapsed: it was not approved within seven days. Propose it again.',
      );
    }
    // Committed with Route's word, then refused; the proposal stays pending.
    if (outcome !== 'approved') refuseActivation(outcome);

    const saved = await this.settlements.account();
    if (!saved) throw new NotFoundException('The payout account could not be saved.');
    return saved;
  }

  /**
   * Taking it back. The proposer, or another approver turning it down -
   * either way the account in force stays, which is the safe direction.
   */
  async withdraw(id: string): Promise<PayoutAccountProposal> {
    refuseSupportSession();
    const { userId, actorLabel } = caller();

    const outcome = await this.db.mutate(async (client, audit): Promise<'withdrawn' | 'lapsed'> => {
      const proposal = await this.locked(client, id);
      if (proposal.state !== 'pending') {
        throw new ConflictException(`That proposal is already ${proposal.state}.`);
      }
      if (proposal.lapsed) {
        await this.expire(client, audit, proposal);
        return 'lapsed';
      }

      await client.query(
        `UPDATE payout_account_proposal
            SET state = 'withdrawn', decided_by = $2, decided_by_label = $3, decided_at = now()
          WHERE id = $1`,
        [id, userId, actorLabel ?? null],
      );
      await closeQueueEntry(client, proposal.approval_request_id, 'Withdrawn.');

      audit({
        action: 'settlement.account_proposal_withdrawn',
        entityType: PROPOSAL_ENTITY,
        entityId: id,
        summary: `Withdrew the change to ${proposal.account_label ?? proposal.provider_account_ref}`,
        before: { state: 'pending' },
        after: { state: 'withdrawn', byProposer: proposal.proposed_by === userId },
      });
      return 'withdrawn';
    });

    if (outcome === 'lapsed') {
      throw new ConflictException('That proposal had already lapsed.');
    }
    return this.read(id);
  }

  // ------------------------------------------------------------- internals

  private async read(id: string): Promise<PayoutAccountProposal> {
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT ${COLUMNS} FROM payout_account_proposal p WHERE p.id = $1`,
        [id],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such proposal.');
    return toProposal(row);
  }

  /**
   * The row, locked, or a 404. Another school's proposal is not there at
   * all under row level security, so it is "no such proposal" in the same
   * words as an id that names nothing.
   */
  private async locked(client: PoolClient, id: string): Promise<Row> {
    const { rows } = await client.query<Row>(
      `SELECT ${COLUMNS} FROM payout_account_proposal p WHERE p.id = $1 FOR UPDATE`,
      [id],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException('No such proposal.');
    return row;
  }

  /** Every pending proposal past its seven days, marked expired. */
  private async lapse(client: PoolClient, audit: AuditRecorder): Promise<void> {
    const { rows } = await client.query<Row>(
      `SELECT ${COLUMNS} FROM payout_account_proposal p
        WHERE p.state = 'pending' AND p.expires_at <= now()
        FOR UPDATE`,
    );
    for (const row of rows) await this.expire(client, audit, row);
  }

  private async expire(client: PoolClient, audit: AuditRecorder, row: Row): Promise<void> {
    await client.query(
      `UPDATE payout_account_proposal SET state = 'expired', decided_at = now() WHERE id = $1`,
      [row.id],
    );
    await closeQueueEntry(client, row.approval_request_id, 'Lapsed after seven days.');
    audit({
      action: 'settlement.account_proposal_expired',
      entityType: PROPOSAL_ENTITY,
      entityId: row.id,
      summary: `The change to ${row.account_label ?? row.provider_account_ref} lapsed unapproved`,
      before: { state: 'pending' },
      after: { state: 'expired' },
    });
  }
}

function refuseSupportSession(): void {
  if (isImpersonated()) {
    throw new ForbiddenException(
      'A support session records the linked account directly; proposals are the school’s own.',
    );
  }
}

function caller(): { userId: string; actorLabel: string | undefined } {
  const context = currentContext();
  if (!context?.userId) throw new ForbiddenException('Not permitted.');
  return { userId: context.userId, actorLabel: context.actorLabel };
}

async function currentAccount(
  client: PoolClient,
): Promise<{ ref: string | null; status: string | null }> {
  const { rows } = await client.query<{ provider_account_ref: string; status: string }>(
    'SELECT provider_account_ref, status FROM payout_account',
  );
  return { ref: rows[0]?.provider_account_ref ?? null, status: rows[0]?.status ?? null };
}

/**
 * A notice to every other person who could approve it (0097, `user_notice`).
 *
 * Who that is comes from the permission rows, not a role's name: a live
 * grant whose role holds A on invoicing_payments and that names no scope -
 * the same question the guard asks of the approve route. The proposer is
 * left out; they know.
 *
 * A notice belongs to a campus and a payout account belongs to the school,
 * so it is filed under the approver's grant's campus, or the school's first
 * campus where the grant is school-wide. A school with no campus has nobody
 * to tell and nothing is written.
 */
async function notifyApprovers(
  client: PoolClient,
  audit: AuditRecorder,
  input: { proposalId: string; proposer: string; proposerLabel: string; label: string },
): Promise<void> {
  const { rows } = await client.query<{ user_id: string; full_name: string; branch_id: string }>(
    `SELECT DISTINCT ON (u.id) u.id AS user_id, u.full_name,
            COALESCE(g.branch_id,
                     (SELECT b.id FROM branch b ORDER BY b.created_at, b.id LIMIT 1)) AS branch_id
       FROM role_grant g
       JOIN role_permission p ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
       JOIN app_user u ON u.id = g.user_id AND u.tenant_id = g.tenant_id
      WHERE p.module = 'invoicing_payments'
        AND p.level = 'A'
        AND g.scope IS NULL
        AND g.valid_from <= now()
        AND (g.valid_until IS NULL OR g.valid_until > now())
        AND u.status = 'active'
        AND u.id <> $1
      ORDER BY u.id, g.branch_id NULLS FIRST`,
    [input.proposer],
  );
  for (const approver of rows) {
    if (!approver.branch_id) continue;
    const { rows: written } = await client.query<{ id: string }>(
      `INSERT INTO user_notice
         (tenant_id, branch_id, user_id, kind, title, body, about_type, about_id)
       VALUES (app_current_tenant_id(), $1, $2, 'payout_account_proposed', $3, $4, $5, $6)
       RETURNING id`,
      [
        approver.branch_id,
        approver.user_id,
        'A change of payout account needs your approval',
        `${input.proposerLabel} proposed that this school’s fees settle to ${input.label}. ` +
          'Nothing changes until somebody other than them approves it, within seven days. ' +
          'If you did not expect this, withdraw it.',
        PROPOSAL_ENTITY,
        input.proposalId,
      ],
    );
    audit({
      action: 'user_notice.created',
      entityType: 'user_notice',
      entityId: written[0]?.id,
      branchId: approver.branch_id,
      summary: `Told ${approver.full_name} a change of payout account awaits approval`,
      after: { userId: approver.user_id, kind: 'payout_account_proposed', proposal: input.proposalId },
    });
  }
}

/** The queue entry that told the other approvers, taken out of their queue. */
async function closeQueueEntry(
  client: PoolClient,
  approvalRequestId: string | null,
  note: string,
): Promise<void> {
  if (!approvalRequestId) return;
  await client.query(
    `UPDATE approval_request SET status = 'withdrawn', decision_note = $2
      WHERE id = $1 AND status = 'pending'`,
    [approvalRequestId, note],
  );
}

const COLUMNS = `p.id, p.provider, p.provider_account_ref, p.account_label, p.account_status,
                 p.proposed_by, p.proposed_by_label, p.proposed_at, p.expires_at, p.state,
                 p.decided_by_label, p.decided_at, p.approval_request_id,
                 (p.expires_at <= now()) AS lapsed,
                 (SELECT a.provider_account_ref FROM payout_account a) AS current_ref`;

interface Row {
  id: string;
  provider: string;
  provider_account_ref: string;
  account_label: string | null;
  account_status: string;
  proposed_by: string;
  proposed_by_label: string | null;
  proposed_at: Date;
  expires_at: Date;
  state: string;
  decided_by_label: string | null;
  decided_at: Date | null;
  approval_request_id: string | null;
  lapsed: boolean;
  current_ref: string | null;
}

function toProposal(row: Row): PayoutAccountProposal {
  const state = row.state === 'pending' && row.lapsed ? 'expired' : row.state;
  const me = currentContext()?.userId;
  return {
    id: row.id,
    provider: row.provider,
    providerAccountRef: row.provider_account_ref,
    accountLabel: row.account_label,
    accountStatus: row.account_status,
    currentAccountRef: row.current_ref,
    state,
    proposedBy: row.proposed_by_label,
    proposedAt: row.proposed_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    canApprove: state === 'pending' && me !== undefined && me !== row.proposed_by && !isImpersonated(),
    decidedBy: row.decided_by_label,
    decidedAt: row.decided_at?.toISOString() ?? null,
  };
}
