import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PermissionService } from '../authz/permission.service';
import { ProposalAppliers } from './proposal-applier';
import type { Applied, DecisionContext, LockedProposal, ProposalApplier } from './proposal-applier';
import type { AiProposalDecision, ConfirmAiProposal, RejectAiProposal } from './ai-proposals.dto';

interface ProposalRow {
  id: string;
  kind: string;
  branch_id: string | null;
  entity_type: string;
  entity_id: string;
  payload: Record<string, unknown>;
  model: string;
  status: string;
  requested_by: string | null;
  created_at: Date;
  confirmed_by: string | null;
  confirmed_by_label: string | null;
  confirmed_at: Date | null;
  rejected_by_label: string | null;
  rejected_at: Date | null;
  decision_reason: string | null;
  applied: Applied | null;
  expires_at: Date;
  expired: boolean;
}

const SELECT = `
  SELECT id, kind, branch_id, entity_type, entity_id, payload, model, status, requested_by,
         created_at, confirmed_by, confirmed_by_label, confirmed_at, rejected_by_label,
         rejected_at, decision_reason, applied,
         created_at + ai_proposal_ttl(kind) AS expires_at,
         now() >= created_at + ai_proposal_ttl(kind) AS expired
    FROM ai_proposal`;

/** Options for a module route that decides one kind through here. */
export interface DecideOptions {
  /** Only a proposal of this kind; any other id reads like not there. */
  readonly kind?: string;
  /**
   * Whether a second confirm by the same person answers with what the first
   * committed (the default) or with a 409. Either way nothing is written twice.
   */
  readonly replay?: boolean;
  /** The person's own wording, for a kind whose applier is `revisable` (S4-WEB-96). */
  readonly revision?: Readonly<Record<string, unknown>>;
}

/** Thrown inside the transaction to say "already confirmed by you"; caught outside it. */
class Replay extends Error {
  constructor(readonly decision: AiProposalDecision) {
    super('replay');
  }
}

/**
 * Deciding a model's proposal: the only path from AI output to marks, money
 * or a student record. S4-AI-02.
 *
 * CLAUDE.md: "AI proposes, a human commits." The AI service can write
 * ai_proposal and nothing else (0055's grants); the API cannot write a
 * proposal at all, only decide one (its column grants); and this service is
 * the one place a decision is made. A confirm is one transaction:
 *
 *   lock the proposal -> may this person decide it -> is it still decidable
 *   -> mark it accepted, naming them -> apply the payload through the owning
 *   module's own service -> record what that wrote -> audit the decision
 *
 * and any refusal along the way - by the module's validation, by a trigger,
 * by the audit write - rolls back the decision with it. There is no state in
 * which a proposal is accepted and its target not written, or the reverse.
 *
 * WHO DECIDES (owner decision D7). The person must hold write on the module
 * the proposal's kind commits into - exams_grading W for an answer-sheet read
 * that becomes a mark, smart_lms W for a practice set - read from role_grant
 * and role_permission, never from a role's name. Then the owning module's own
 * reach rule, from the grant's scope: a teacher confirms marks for children
 * they teach that subject to, as on the mark sheet. That is the whole test,
 * for the person whose action asked the model as for anyone else: the teacher
 * who scanned the answer sheets may check and confirm the marks the model
 * read from them (owner decision G1, S4-AI-08, which replaced S4-AI-02's
 * "never the requester"). What G1 did not change is that a person decides: a
 * request always carries a user, never a model or a service, and only a
 * signed-in user reaches this service. A support session decides nothing: the
 * record of decision is a named person of the school.
 *
 * WHAT IS REFUSED. A kind no module has registered an applier for (422); a
 * proposal already decided or superseded (409 - except a retried confirm by
 * the same person, which answers with what was committed and writes nothing);
 * one older than its kind allows (410, ai_proposal_ttl in 0104); and one whose
 * target has changed since the model looked (409), which the owning module
 * judges.
 *
 * NO EDITING. The handoff does not specify edit-before-confirm, and 0055 makes
 * a proposal's content immutable: a person who wants a different answer
 * rejects this one, with a reason, and writes their own through the module.
 * The one exception is a kind whose applier is `correctable` - an
 * answer-sheet read (S4-AI-05), where checking each mark against the scan is
 * the review itself. The teacher's corrections travel with the confirm; the
 * applier commits them and records the model's value beside the confirmed
 * one in `applied`. The proposal row is still exactly what the model read.
 */
@Injectable()
export class AiProposalsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
    private readonly appliers: ProposalAppliers,
  ) {}

  async confirm(
    tenantId: string,
    userId: string,
    proposalId: string,
    body: ConfirmAiProposal,
    options: DecideOptions = {},
  ): Promise<AiProposalDecision> {
    refuseSupport();
    try {
      return await this.db.mutate((client, audit) =>
        this.confirmLocked(client, audit, tenantId, userId, proposalId, body, options),
      );
    } catch (error) {
      if (error instanceof Replay) return error.decision;
      throw error;
    }
  }

  /**
   * The confirm, inside a transaction the caller holds: for a module that
   * decides several proposals as one act (S4-WEB-96's "approve all for a
   * class", where every pupil's approval commits or none does). The same
   * checks, the same write and the same audit as a confirm on its own; a
   * replay is refused (409) here rather than answered, since the caller's
   * transaction is not this one's to end.
   */
  async confirmWithin(
    client: PoolClient,
    audit: AuditRecorder,
    tenantId: string,
    userId: string,
    proposalId: string,
    body: ConfirmAiProposal,
    options: DecideOptions = {},
  ): Promise<AiProposalDecision> {
    refuseSupport();
    try {
      return await this.confirmLocked(client, audit, tenantId, userId, proposalId, body, options);
    } catch (error) {
      if (error instanceof Replay) {
        throw new ConflictException('This proposal is already accepted. A decision is final.');
      }
      throw error;
    }
  }

  private async confirmLocked(
    client: PoolClient,
    audit: AuditRecorder,
    tenantId: string,
    userId: string,
    proposalId: string,
    body: ConfirmAiProposal,
    options: DecideOptions,
  ): Promise<AiProposalDecision> {
    const row = await this.lock(client, proposalId, options.kind);
    const applier = await this.decider(tenantId, userId, row);
    const correcting = body.corrections !== undefined || body.total !== undefined;
    const context: DecisionContext = {
      tenantId,
      userId,
      proposal: locked(row),
      ...(body.corrections !== undefined
        ? { corrections: body.corrections.map((c) => ({ question: c.question, marks: c.marks })) }
        : {}),
      ...(body.total !== undefined ? { total: body.total } : {}),
      ...(options.revision !== undefined ? { revision: options.revision } : {}),
    };
    await applier.reach(client, context);

    if (row.status === 'accepted' && row.confirmed_by === userId && options.replay !== false) {
      throw new Replay(view(row, true));
    }
    if (row.status !== 'proposed') {
      throw new ConflictException(
        `This proposal is already ${row.status}. A decision is final; ask the model again for a new one.`,
      );
    }
    if (row.expired) {
      throw new GoneException(
        `This proposal expired on ${row.expires_at.toISOString()} without a decision. ` +
          'Ask the model again, or reject it.',
      );
    }
    if (correcting && !applier.correctable) {
      throw new UnprocessableEntityException(
        `A ${row.kind} proposal is confirmed as proposed or not at all; it takes no corrections. ` +
          'Reject it and write your own instead.',
      );
    }
    if (options.revision !== undefined && !applier.revisable) {
      throw new UnprocessableEntityException(
        `A ${row.kind} proposal is confirmed as proposed or not at all; it cannot be reworded. ` +
          'Reject it and write your own instead.',
      );
    }
    const stale = await applier.stale(client, context);
    if (stale) {
      throw new ConflictException(`${stale} Ask the model again rather than overwrite it.`);
    }

    const note = body.note?.trim() || null;
    await client.query(
      `UPDATE ai_proposal
          SET status = 'accepted', confirmed_by = $2, confirmed_by_label = $3,
              confirmed_at = now(), decision_reason = $4
        WHERE id = $1`,
      [row.id, userId, label(), note],
    );

    const applied = await applier.apply(client, audit, context);

    await client.query('UPDATE ai_proposal SET applied = $2 WHERE id = $1', [
      row.id,
      JSON.stringify(applied),
    ]);
    audit({
      action: 'ai_proposal.accepted',
      entityType: 'ai_proposal',
      entityId: row.id,
      branchId: row.branch_id ?? undefined,
      summary: `${row.kind} proposal confirmed: ${applied.summary}`,
      ...(note ? { reason: note } : {}),
      before: { status: 'proposed' },
      after: {
        status: 'accepted',
        model: row.model,
        applied: { entityType: applied.entityType, entityId: applied.entityId },
      },
    });

    return view(await this.lock(client, row.id), false);
  }

  async reject(
    tenantId: string,
    userId: string,
    proposalId: string,
    body: RejectAiProposal,
    options: DecideOptions = {},
  ): Promise<AiProposalDecision> {
    refuseSupport();
    const reason = body.reason.trim();
    return this.db.mutate(async (client, audit) => {
      const row = await this.lock(client, proposalId, options.kind);
      const applier = await this.decider(tenantId, userId, row);
      await applier.reach(client, { tenantId, userId, proposal: locked(row) });
      if (row.status !== 'proposed') {
        throw new ConflictException(
          `This proposal is already ${row.status}. A decision is final; ask the model again for a new one.`,
        );
      }

      await client.query(
        `UPDATE ai_proposal
            SET status = 'rejected', rejected_by = $2, rejected_by_label = $3,
                rejected_at = now(), decision_reason = $4
          WHERE id = $1`,
        [row.id, userId, label(), reason],
      );
      audit({
        action: 'ai_proposal.rejected',
        entityType: 'ai_proposal',
        entityId: row.id,
        branchId: row.branch_id ?? undefined,
        summary: `${row.kind} proposal about ${row.entity_type} ${row.entity_id} rejected`,
        reason,
        before: { status: 'proposed' },
        after: { status: 'rejected', model: row.model },
      });
      return view(await this.lock(client, row.id), false);
    });
  }

  /**
   * The proposal, locked for this transaction. Row level security keeps it
   * to this school, so another school's id and no id read the same.
   */
  private async lock(client: PoolClient, proposalId: string, kind?: string): Promise<ProposalRow> {
    const { rows } = await client.query<ProposalRow>(`${SELECT} WHERE id = $1 FOR UPDATE`, [proposalId]);
    const row = rows[0];
    if (!row || (kind !== undefined && row.kind !== kind)) {
      throw new NotFoundException('No such proposal.');
    }
    return row;
  }

  /**
   * The applier for this kind, once the caller holds write on its module.
   *
   * Permission before the kind's support, so somebody who may not decide
   * marks learns nothing about which kinds are decidable.
   */
  private async decider(tenantId: string, userId: string, row: ProposalRow): Promise<ProposalApplier> {
    const applier = this.appliers.for(row.kind);
    const module = applier?.module ?? KIND_MODULE[row.kind];
    const allowed =
      module !== undefined &&
      (await this.permissions.isAllowed({ tenantId, userId, module, level: 'W' }));
    if (!allowed) throw new ForbiddenException('Not permitted to decide this proposal.');
    if (!applier) {
      throw new UnprocessableEntityException(
        `A ${row.kind} proposal cannot be decided yet: no module commits it. ` +
          `Decidable kinds: ${this.appliers.kinds().join(', ') || 'none'}.`,
      );
    }
    return applier;
  }
}

/**
 * The module each kind commits into, for the kinds whose applier is not
 * built yet. Used only to answer "may you decide this" before saying it
 * cannot be decided; an applier names its own module.
 */
const KIND_MODULE: Record<string, string> = {
  risk: 'ai_student_insights',
  paper: 'exams_grading',
  ocr: 'exams_grading',
  route: 'transport',
  nudge: 'invoicing_payments',
  practice: 'smart_lms',
  notes: 'smart_lms',
  quiz: 'exams_grading',
};

function refuseSupport(): void {
  if (currentContext()?.impersonatedBy) {
    throw new ForbiddenException(
      'A support session cannot decide a model’s proposal. The record of decision is a named ' +
        'person of the school.',
    );
  }
}

function label(): string {
  const context = currentContext();
  const name = context?.actorLabel ?? context?.userId;
  if (!name) throw new ForbiddenException('Not permitted.');
  return name;
}

function locked(row: ProposalRow): LockedProposal {
  return {
    id: row.id,
    kind: row.kind,
    branchId: row.branch_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    payload: row.payload,
    model: row.model,
    status: row.status,
    requestedBy: row.requested_by,
    createdAt: row.created_at,
  };
}

function view(row: ProposalRow, replayed: boolean): AiProposalDecision {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    entityType: row.entity_type,
    entityId: row.entity_id,
    model: row.model,
    confirmedBy: row.confirmed_by_label,
    confirmedAt: row.confirmed_at?.toISOString() ?? null,
    rejectedBy: row.rejected_by_label,
    rejectedAt: row.rejected_at?.toISOString() ?? null,
    reason: row.decision_reason,
    expiresAt: row.expires_at.toISOString(),
    applied: row.applied,
    replayed,
  };
}
