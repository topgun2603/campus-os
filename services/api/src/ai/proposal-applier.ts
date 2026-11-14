import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';

/** An ai_proposal row as the confirm route holds it: locked, in this school. */
export interface LockedProposal {
  readonly id: string;
  readonly kind: string;
  readonly branchId: string | null;
  readonly entityType: string;
  readonly entityId: string;
  readonly payload: Record<string, unknown>;
  readonly model: string;
  readonly status: string;
  readonly requestedBy: string | null;
  readonly createdAt: Date;
}

/** One question's mark as the confirming person read it (an answer-sheet read, S4-AI-05). */
export interface Correction {
  readonly question: string;
  readonly marks: number;
}

/** Who is deciding, and about what. */
export interface DecisionContext {
  readonly tenantId: string;
  readonly userId: string;
  readonly proposal: LockedProposal;
  /**
   * What the person corrected before confirming, for a kind whose applier is
   * `correctable`. The proposal itself is never edited (0055): the applier
   * commits the corrected value and records both in what it returns.
   */
  readonly corrections?: readonly Correction[];
  /** The total the person confirms, where the kind asks for one. */
  readonly total?: number;
  /**
   * The person's own words in place of the model's, for a kind whose applier
   * is `revisable` (an AI reading of a pupil, S4-WEB-96: "edit then
   * approve"). The proposal is never edited (0055): the applier commits the
   * person's text as its own row and the model's stays on the proposal.
   */
  readonly revision?: Readonly<Record<string, unknown>>;
}

/**
 * What confirming a proposal wrote, stored on ai_proposal.applied (0104) and
 * handed back to a retried confirm instead of writing it again.
 */
export interface Applied {
  /** The row it became: 'exam_mark', 'practice_set'. */
  readonly entityType: string;
  readonly entityId: string;
  /** One sentence, for the person and the audit trail. */
  readonly summary: string;
  /** Whatever else the owning module's screen needs to show the result. */
  readonly detail: Record<string, unknown>;
}

/**
 * How one kind of proposal is committed: by the module that owns its target,
 * through that module's own service.
 *
 * The confirm route is the only caller. It holds the transaction, the lock on
 * the proposal and the decision; an applier contributes the three answers
 * only the owning module can give - whose rows these are, whether the target
 * has moved since the model looked, and the write itself, with that module's
 * validation and audit. An applier never touches ai_proposal.
 */
export interface ProposalApplier {
  readonly kind: string;
  /**
   * The module whose write permission decides this kind (owner decision D7):
   * marks write for a marks proposal. Read from role_grant and role_permission
   * by PermissionService - never a role name.
   */
  readonly module: string;

  /**
   * Whether a confirm may carry corrections (an answer-sheet read: the
   * teacher fixes a misread question, then confirms). A kind without it is
   * accepted as proposed or not at all, and a confirm that sends corrections
   * for it is refused.
   */
  readonly correctable?: boolean;

  /**
   * Whether a confirm may carry a revision: the person's own wording of what
   * the model wrote, committed instead of it (S4-WEB-96). A kind without it
   * refuses one.
   */
  readonly revisable?: boolean;

  /**
   * Throws unless the proposal is about rows the caller reaches through their
   * grants' scope. Out of reach reads like not there (404), as the module's
   * own routes answer it. Asked before every confirm and every reject.
   */
  reach(client: PoolClient, context: DecisionContext): Promise<void>;

  /**
   * Why the target has changed since the model looked, in a sentence; null
   * when it has not. A stale proposal is refused rather than applied over
   * somebody's later work.
   */
  stale(client: PoolClient, context: DecisionContext): Promise<string | null>;

  /**
   * Writes the target, through the owning module's service, on this client -
   * the confirm route's transaction. The proposal is already marked accepted
   * when this runs, which is what the target tables' triggers (0074, 0105)
   * require. Any throw rolls back the decision with it.
   */
  apply(client: PoolClient, audit: AuditRecorder, context: DecisionContext): Promise<Applied>;
}

/**
 * The kinds the confirm route can commit, registered by the modules that own
 * their targets.
 *
 * A registry rather than imports, so the dependency points one way: exams and
 * learning know the AI module, the AI module knows neither. A kind nobody has
 * registered - risk, paper, route, until their items build them - is
 * refused, not guessed at.
 */
@Injectable()
export class ProposalAppliers {
  private readonly byKind = new Map<string, ProposalApplier>();

  register(applier: ProposalApplier): void {
    if (this.byKind.has(applier.kind)) {
      throw new Error(`A ${applier.kind} proposal already has an applier; a kind has one owner.`);
    }
    this.byKind.set(applier.kind, applier);
  }

  for(kind: string): ProposalApplier | undefined {
    return this.byKind.get(kind);
  }

  kinds(): string[] {
    return [...this.byKind.keys()].sort();
  }
}
