import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { DatabaseError } from 'pg';
import { DatabaseService } from '../database/database.service';
import { MONEY_MODULES, PermissionService } from '../authz/permission.service';
import { ScopeService } from '../authz/scope.service';
import { rupees } from '../finance/finance.service';
import type {
  ApprovalDecision,
  ApprovalQuery,
  ApprovalRequest,
  RaiseApproval,
  WithdrawApproval,
} from './approvals.dto';

/**
 * Deciding the things a person has to decide.
 *
 * One thing here is unlike every other module in this service, and it is the
 * whole point of the item: **the guard cannot answer this one**.
 *
 * `@RequirePermission({ module, level })` names its module in a decorator,
 * which works because a route about invoices is always about invoices. An
 * approval is not about a fixed module - it is about whatever module the row
 * names, and the row has not been read when the guard runs. A decorator
 * saying `level: 'A'` on some fixed module would let somebody holding A on
 * invoicing_payments decide a payroll request, which is precisely the thing
 * the module column exists to prevent.
 *
 * So the check happens here, after the read, against the row's own module.
 * The routes still declare a coarse floor - you need some login and some
 * reach - and this is the check that actually decides.
 *
 * The second thing: deciding does not read the status and then write it.
 * Two heads pressing approve at the same moment would both see 'pending'.
 * The UPDATE goes straight in, the row lock serialises them, and the
 * decided-once trigger refuses the loser - which arrives here as a 409.
 */
@Injectable()
export class ApprovalsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
    private readonly scope: ScopeService,
  ) {}

  /**
   * The queue, narrowed twice: to modules the caller may read, and to the
   * campuses they act in.
   *
   * A person with no module at all gets an empty list rather than an error.
   * That is the honest answer - there is nothing waiting on them - and it is
   * also the one that does not tell them which modules exist.
   */
  async list(tenantId: string, userId: string, query: ApprovalQuery): Promise<ApprovalRequest[]> {
    const readable = await this.queueModules(tenantId, userId, 'R');
    const decidable = await this.queueModules(tenantId, userId, 'A');
    const modules = query.waitingOnMe ? decidable : readable;
    if (!modules.length) return [];

    const params: unknown[] = [modules];
    const clauses = [`a.module = ANY($1::text[])`];

    if (query.waitingOnMe) {
      clauses.push(`a.status = 'pending'`);
    } else if (query.status) {
      params.push(query.status);
      clauses.push(`a.status = $${params.length}`);
    }

    if (query.module) {
      // Narrowing, never widening: it intersects the modules above.
      params.push(query.module);
      clauses.push(`a.module = $${params.length}`);
    }

    // A request with no branch on it is school-wide and everyone in reach
    // sees it; one that names a campus belongs to that campus.
    const reach = await this.scope.branchReach(tenantId, userId);
    if (!reach.everyone) {
      params.push(reach.branchIds);
      clauses.push(`(a.branch_id IS NULL OR a.branch_id = ANY($${params.length}::uuid[]))`);
    }
    if (query.branchId) {
      params.push(query.branchId);
      clauses.push(`a.branch_id = $${params.length}`);
    }

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<Row>(
        `SELECT ${COLUMNS}
           FROM approval_request a
          WHERE ${clauses.join(' AND ')}
          -- Oldest first inside pending: the thing that has waited longest is
          -- the thing somebody is chasing. Decided ones read newest first,
          -- because that is a history and histories are read from the top.
          ORDER BY (a.status = 'pending') DESC,
                   CASE WHEN a.status = 'pending' THEN a.requested_at END ASC,
                   a.requested_at DESC`,
        params,
      );
      return result.rows;
    });

    const canDecide = new Set(decidable);
    return rows.map((row) => toRequest(row, canDecide.has(row.module)));
  }

  async get(tenantId: string, userId: string, id: string): Promise<ApprovalRequest> {
    const row = await this.visible(tenantId, userId, id);
    const decidable = await this.permissions.modulesAtLeast(tenantId, userId, 'A');
    return toRequest(row, decidable.includes(row.module));
  }

  /**
   * Raising one needs W on the module it is about.
   *
   * Which is the same permission as doing the thing unapproved would need, and
   * that is deliberate: asking for a waiver is the clerk's job, granting it is
   * not. Somebody who cannot touch invoices at all has no business filling the
   * finance queue.
   */
  async raise(
    tenantId: string,
    userId: string,
    actorLabel: string | undefined,
    body: RaiseApproval,
  ): Promise<ApprovalRequest> {
    await this.mustHold(tenantId, userId, body.module, 'W');

    const id = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO approval_request
           (tenant_id, branch_id, entity_type, entity_id, module, summary, reason,
            amount_paise, requested_by_label, supersedes_id)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          body.branchId ?? null,
          body.entityType,
          body.entityId,
          body.module,
          body.summary,
          body.reason ?? null,
          body.amountPaise ?? null,
          actorLabel ?? null,
          body.supersedesId ?? null,
        ],
      ).catch(translate);

      const created = rows[0];
      if (!created) throw new ConflictException('The request could not be raised.');

      audit({
        action: 'approval.raised',
        entityType: 'approval_request',
        entityId: created.id,
        branchId: body.branchId,
        summary: body.summary,
        reason: body.reason,
        after: {
          module: body.module,
          about: `${body.entityType}:${body.entityId}`,
          amountPaise: body.amountPaise ?? null,
        },
      });

      return created.id;
    });

    return this.get(tenantId, userId, id);
  }

  /**
   * The decision. A on the module the row names, and nothing less.
   *
   * The reason is required by the DTO rather than by the database, because
   * the database also carries rows written by a migration and a backfill.
   * What a person decides, a person explains.
   */
  async decide(
    tenantId: string,
    userId: string,
    actorLabel: string | undefined,
    id: string,
    decision: ApprovalDecision,
  ): Promise<ApprovalRequest> {
    const before = await this.visible(tenantId, userId, id);
    await this.mustHold(tenantId, userId, before.module, 'A');
    decidedElsewhere(before);

    if (before.status === 'withdrawn') {
      throw new ConflictException('That request was withdrawn, so there is nothing to decide.');
    }

    await this.db.mutate(async (client, audit) => {
      /*
       * No `AND status = 'pending'` here, and that is the careful part.
       *
       * Filtering on the status would update no rows for the second of two
       * simultaneous approvers, and this method would have to guess why -
       * decided already, withdrawn, or gone. Going straight at the row means
       * the loser waits on the lock and then meets the trigger, which knows
       * exactly what happened and says so.
       *
       * The module is re-asserted so the permission just checked is the
       * permission that applies to the row being written.
       */
      const result = await client
        .query(
          `UPDATE approval_request
              SET status = $2, decided_at = now(), decided_by_label = $3, decision_note = $4
            WHERE id = $1 AND module = $5`,
          [id, decision.status, actorLabel ?? null, decision.reason, before.module],
        )
        .catch(translate);

      if (!result.rowCount) throw new NotFoundException('No such approval request.');

      audit({
        action: `approval.${decision.status}`,
        entityType: 'approval_request',
        entityId: id,
        branchId: before.branch_id ?? undefined,
        summary: before.summary,
        reason: decision.reason,
        before: { status: before.status },
        after: {
          status: decision.status,
          module: before.module,
          about: `${before.entity_type}:${before.entity_id}`,
          amountPaise: before.amount_paise === null ? null : Number(before.amount_paise),
        },
      });
    });

    return this.get(tenantId, userId, id);
  }

  /**
   * Taking it back, which is a status and never a delete.
   *
   * W on the module - the same thing raising it needed. The table has no
   * requester id to compare against, only a label: who asked is recorded in
   * audit_event, which is the system of record for who did what, and a text
   * label is not an identity to authorise against.
   */
  async withdraw(
    tenantId: string,
    userId: string,
    id: string,
    body: WithdrawApproval,
  ): Promise<ApprovalRequest> {
    const before = await this.visible(tenantId, userId, id);
    await this.mustHold(tenantId, userId, before.module, 'W');
    decidedElsewhere(before);

    if (before.status !== 'pending') {
      throw new ConflictException(`That request is already ${before.status}.`);
    }

    await this.db.mutate(async (client, audit) => {
      const result = await client
        .query(
          `UPDATE approval_request SET status = 'withdrawn', decision_note = $2
            WHERE id = $1 AND status = 'pending'`,
          [id, body.reason],
        )
        .catch(translate);

      // Withdrawal is not a decision, so there is no trigger to lose a race
      // to: whoever gets there second finds nothing pending.
      if (!result.rowCount) {
        throw new ConflictException('That request is no longer pending.');
      }

      audit({
        action: 'approval.withdrawn',
        entityType: 'approval_request',
        entityId: id,
        branchId: before.branch_id ?? undefined,
        summary: before.summary,
        reason: body.reason,
        before: { status: 'pending' },
        after: { status: 'withdrawn' },
      });
    });

    return this.get(tenantId, userId, id);
  }

  // ------------------------------------------------------------- internals

  /**
   * The modules whose requests this person's queue holds, at a level.
   *
   * A request is not a row any grant's scope can be asked about - it names
   * an entity by type and id, and its summary and reason are free text - so a
   * grant narrowed to particular children cannot be narrowed to the requests
   * about them. On a money module that matters: "waive a term's tuition for
   * Aarav, whose father lost his job" sat in every parent's queue at that
   * campus, because the parent preset holds R on invoicing_payments for its
   * own children (S2-PAY-10). So a money module's requests are read through
   * a grant that names no scope - the office's - and not through a parent's.
   *
   * Only the money modules, deliberately: the same question asked of every
   * module would take attendance and exam requests away from class teachers,
   * whose grants are narrowed to their sections. That is a change to staff
   * behaviour and belongs in its own item.
   */
  private async queueModules(
    tenantId: string,
    userId: string,
    level: 'R' | 'A',
  ): Promise<string[]> {
    const [held, wholeSchool] = await Promise.all([
      this.permissions.modulesAtLeast(tenantId, userId, level),
      this.permissions.modulesAtLeast(tenantId, userId, level, { unscoped: true }),
    ]);
    return held.filter((module) => !MONEY_MODULES.has(module) || wholeSchool.includes(module));
  }

  /**
   * The row, or a 404.
   *
   * Row level security means another school's request is simply not there, so
   * "no such request" is the true answer as well as the safe one.
   */
  private async read(tenantId: string, id: string): Promise<Row> {
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT ${COLUMNS} FROM approval_request a WHERE a.id = $1`,
        [id],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such approval request.');
    return row;
  }

  /**
   * The row, if this caller may see it at all - and 404 if not.
   *
   * Two different answers for two different situations. Somebody who cannot
   * read the module gets "no such request", the same words another school
   * gets, because otherwise a 403 confirms that a request with that id
   * exists and is about finance. Somebody who can read it but not decide it
   * gets a 403, which is the truth and is useful: they are looking at it.
   */
  private async visible(tenantId: string, userId: string, id: string): Promise<Row> {
    const row = await this.read(tenantId, id);
    const readable = await this.permissions.isAllowed({
      tenantId,
      userId,
      module: row.module,
      level: 'R',
      // A request about money, through a grant that names no scope: see
      // queueModules.
      unscoped: MONEY_MODULES.has(row.module),
    });
    if (!readable) throw new NotFoundException('No such approval request.');
    return row;
  }

  /**
   * Deliberately the same wording whichever module was short.
   *
   * Naming it would let a caller enumerate their own gaps one request at a
   * time, which is a map of the school's permission matrix.
   */
  private async mustHold(
    tenantId: string,
    userId: string,
    module: string,
    level: 'R' | 'W' | 'A',
  ): Promise<void> {
    const allowed = await this.permissions.isAllowed({ tenantId, userId, module, level });
    if (!allowed) throw new ForbiddenException('Not permitted.');
  }
}

/**
 * A change of payout account sits in this queue so that the other approvers
 * see it, and is decided where deciding it writes the account (S2-PAY-13).
 * Approving the queue entry here would mark it approved and change nothing -
 * and would skip the rule that the proposer cannot approve their own change.
 */
function decidedElsewhere(row: Row): void {
  if (row.entity_type === 'payout_account_proposal') {
    throw new ConflictException(
      'A change of payout account is approved or withdrawn on the payout account itself.',
    );
  }
}

const COLUMNS = `a.id, a.entity_type, a.entity_id, a.module, a.summary, a.reason,
                 a.amount_paise, a.branch_id, a.requested_by_label, a.requested_at,
                 a.status, a.decided_by_label, a.decided_at, a.decision_note,
                 a.supersedes_id`;

interface Row {
  id: string;
  entity_type: string;
  entity_id: string;
  module: string;
  summary: string;
  reason: string | null;
  amount_paise: string | null;
  branch_id: string | null;
  requested_by_label: string | null;
  requested_at: Date;
  status: string;
  decided_by_label: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  supersedes_id: string | null;
}

function toRequest(row: Row, canDecide: boolean): ApprovalRequest {
  const paise = row.amount_paise === null ? null : Number(row.amount_paise);
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    module: row.module,
    summary: row.summary,
    reason: row.reason,
    amountPaise: paise,
    amount: paise === null ? null : rupees(paise),
    branchId: row.branch_id,
    requestedByLabel: row.requested_by_label,
    requestedAt: row.requested_at.toISOString(),
    status: row.status,
    decidedByLabel: row.decided_by_label,
    decidedAt: row.decided_at?.toISOString() ?? null,
    decisionNote: row.decision_note,
    supersedesId: row.supersedes_id,
    canDecide: canDecide && row.status === 'pending',
  };
}

/**
 * The database's refusals, in words a screen can act on.
 *
 * The invariants are the migration's and are not re-implemented here - this
 * only translates. A decided request met again is a 409 and not a 500.
 */
function translate(error: unknown): never {
  const e = error as DatabaseError;

  if (/already (approved|rejected)/.test(e.message ?? '')) {
    throw new ConflictException(
      'That request has already been decided. Raise a new one that supersedes it.',
    );
  }
  if (/author of a decision cannot be changed/.test(e.message ?? '')) {
    throw new ConflictException('A decision cannot be reassigned to somebody else.');
  }
  if (e.constraint === 'approval_request_supersedes_fk') {
    throw new NotFoundException('The request this one supersedes does not exist.');
  }
  if (e.constraint === 'approval_request_branch_fk') {
    throw new NotFoundException('No such campus.');
  }

  throw error;
}
