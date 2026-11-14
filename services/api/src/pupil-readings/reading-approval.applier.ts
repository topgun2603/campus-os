import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { currentContext } from '../database/tenant-context';
import { ProposalAppliers } from '../ai/proposal-applier';
import type { Applied, DecisionContext, ProposalApplier } from '../ai/proposal-applier';
import { PupilReadingsService } from './pupil-readings.service';
import type { ReadingFigureView, ReadingPointView, ReadingStepView } from './pupil-readings.dto';

const NOT_HERE = 'No such proposal.';

/** A teacher's wording of a reading, as the edit route hands it over (ApproveEditedReading). */
export interface ReadingRevision {
  readonly summary: string;
  readonly strengths: readonly { point: string; figureKeys?: readonly string[] }[];
  readonly concerns: readonly { point: string; figureKeys?: readonly string[] }[];
  readonly nextSteps: readonly { step: string }[];
}

interface ReadingPayload {
  asOf?: string;
  summary?: string;
  strengths?: ReadingPointView[];
  concerns?: ReadingPointView[];
  nextSteps?: ReadingStepView[];
  facts?: { figures?: ReadingFigureView[] };
}

/**
 * A 'reading' proposal (0297): an AI reading of one pupil (S4-AI-11),
 * approved before a family sees it (S4-WEB-96).
 *
 * Confirming it commits the text a family will read - one
 * pupil_reading_approval row (0300) - in the confirm route's transaction,
 * audited there with the decision. Approved as written, the row copies the
 * model's words; edited, it holds the teacher's (`revisable`), and the model's
 * stay on the proposal for the trail. A cited figure must be one the model was
 * given, so a teacher's edit cannot cite a figure the school's rows never gave.
 *
 * Decided by exams_grading W (DECIDE_READINGS), reached as staff through the
 * grants that carry it: the class teacher of the pupil's section, through
 * own_sections, or anyone the school grants it across a campus or the school.
 * Never through guardianship or the pupil's own record. Out of reach reads
 * like not there, as every applier answers.
 *
 * Never stale: a newer reading of the same pupil supersedes this one before
 * anybody decides it, which the confirm route refuses as already decided.
 */
@Injectable()
export class ReadingApprovalApplier implements ProposalApplier, OnModuleInit {
  readonly kind = 'reading';
  readonly module = 'exams_grading';
  readonly revisable = true;

  constructor(
    private readonly appliers: ProposalAppliers,
    private readonly readings: PupilReadingsService,
  ) {}

  onModuleInit(): void {
    this.appliers.register(this);
  }

  async reach(_client: PoolClient, context: DecisionContext): Promise<void> {
    const { proposal, tenantId, userId } = context;
    if (proposal.entityType !== 'student') throw new NotFoundException(NOT_HERE);
    if (!(await this.readings.mayDecide(tenantId, userId, proposal.entityId))) {
      throw new NotFoundException(NOT_HERE);
    }
  }

  stale(): Promise<string | null> {
    return Promise.resolve(null);
  }

  async apply(client: PoolClient, audit: AuditRecorder, context: DecisionContext): Promise<Applied> {
    const { proposal, userId } = context;
    const payload = proposal.payload as ReadingPayload;
    const studentId = proposal.entityId;
    const { rows: pupils } = await client.query<{ branch_id: string }>('SELECT branch_id FROM student WHERE id = $1', [
      studentId,
    ]);
    const branchId = pupils[0]?.branch_id ?? proposal.branchId;
    if (!branchId) throw new NotFoundException(NOT_HERE);

    const model = {
      summary: payload.summary ?? '',
      strengths: payload.strengths ?? [],
      concerns: payload.concerns ?? [],
      nextSteps: payload.nextSteps ?? [],
    };
    const edited = context.revision !== undefined;
    const text = edited ? revised(context.revision as unknown as ReadingRevision, payload.facts?.figures ?? []) : model;
    if (text.summary.trim() === '') {
      throw new UnprocessableEntityException('A reading needs a summary before a family can read it.');
    }

    const by = currentContext()?.actorLabel ?? userId;
    // The decision's note, if any, is the proposal's decision_reason: one place for it.
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO pupil_reading_approval
         (tenant_id, branch_id, proposal_id, student_id, edited, summary, strengths, concerns, next_steps,
          as_of, approved_by, approved_by_label)
       VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        branchId,
        proposal.id,
        studentId,
        edited,
        text.summary.trim(),
        JSON.stringify(text.strengths),
        JSON.stringify(text.concerns),
        JSON.stringify(text.nextSteps),
        payload.asOf ? new Date(payload.asOf) : proposal.createdAt,
        userId,
        by,
      ],
    );
    const id = rows[0]!.id;
    const summary = edited
      ? 'AI reading of a pupil edited and approved by a teacher; families now see the edited text'
      : 'AI reading of a pupil approved by a teacher as written; families now see it';
    audit({
      action: edited ? 'pupil_reading.edited_and_approved' : 'pupil_reading.approved',
      entityType: 'pupil_reading_approval',
      entityId: id,
      branchId,
      summary,
      // Edited: what the model wrote and what the family reads, side by side on the trail.
      ...(edited ? { before: { proposalId: proposal.id, ...model } } : {}),
      after: { proposalId: proposal.id, studentId, edited, ...(edited ? text : {}) },
    });
    return {
      entityType: 'pupil_reading_approval',
      entityId: id,
      summary,
      detail: { studentId, edited },
    };
  }
}

/** The teacher's wording, with each cited figure resolved from those the model was given. */
function revised(
  revision: ReadingRevision,
  figures: readonly ReadingFigureView[],
): { summary: string; strengths: ReadingPointView[]; concerns: ReadingPointView[]; nextSteps: ReadingStepView[] } {
  const byKey = new Map(figures.map((f) => [f.key, f]));
  const points = (list: ReadingRevision['strengths']): ReadingPointView[] =>
    list.map((p) => ({
      point: p.point.trim(),
      figures: [...new Set(p.figureKeys ?? [])].map((key) => {
        const figure = byKey.get(key);
        if (!figure) {
          throw new UnprocessableEntityException(
            `A point cites the figure "${key}", which this reading was not written from. ` +
              'Cite only the figures shown with the reading.',
          );
        }
        return { ...figure };
      }),
    }));
  return {
    summary: revision.summary.trim(),
    strengths: points(revision.strengths),
    concerns: points(revision.concerns),
    nextSteps: revision.nextSteps.map((s) => ({ step: s.step.trim() })),
  };
}
