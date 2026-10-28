import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { ProposalAppliers } from '../ai/proposal-applier';
import { PupilConsentService } from '../consent/consent.service';
import type { Applied, DecisionContext, ProposalApplier } from '../ai/proposal-applier';
import { paperReach, reachesSection } from './exam-reach';
import { MarksService } from './marks.service';
import type { MarkEntry } from './exams.dto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_HERE = 'No such proposal.';

/**
 * An 'ocr' proposal: a model's read of one child's answer sheet for one paper.
 *
 *   entity_type  'exam_paper', entity_id the paper
 *   payload      { studentId, marks?, absent?, remark? }
 *
 * Exactly a MarkEntry, so confirming it is entering that mark: MarksService's
 * own path, with its rules - a sealed paper, a sheet still being entered, a
 * mark within the paper's total, a child in the class and in the confirmer's
 * reach - and its own audit events, plus the mark's pointer back at the
 * proposal (0105). The pipeline that files these is S4-AI-05; the shape is
 * fixed here because this is the side that commits it.
 *
 * Decided by exams_grading W - the permission that enters marks - and reached
 * as the mark sheet reaches: a teacher their own sections in their subject, an
 * HOD or a principal the whole class.
 *
 * Stale when this child's mark in this exam subject was written or changed
 * after the model read the sheet: somebody has already decided what the mark
 * is, and the read would overwrite them.
 *
 * Refused (422) unless the pupil's guardian's consent to AI reading of answer
 * sheets is in force now (S4-API-06, ADR-0018). The database refused the read
 * being filed without it; this refuses one filed before a withdrawal becoming
 * a mark after it. The teacher marks that sheet by hand.
 */
@Injectable()
export class OcrMarksApplier implements ProposalApplier, OnModuleInit {
  readonly kind = 'ocr';
  readonly module = 'exams_grading';

  constructor(
    private readonly appliers: ProposalAppliers,
    private readonly marks: MarksService,
    private readonly consent: PupilConsentService,
  ) {}

  onModuleInit(): void {
    this.appliers.register(this);
  }

  async reach(client: PoolClient, context: DecisionContext): Promise<void> {
    const { proposal, userId } = context;
    if (proposal.entityType !== 'exam_paper') {
      throw new UnprocessableEntityException('An answer-sheet read is about an exam paper. Reject it instead.');
    }
    const studentId = proposal.payload['studentId'];
    if (typeof studentId !== 'string' || !UUID.test(studentId)) {
      throw new UnprocessableEntityException('This read names no child. Reject it instead.');
    }
    const { rows } = await client.query<{
      branch_id: string;
      class_id: string;
      subject_id: string;
      section_id: string | null;
    }>(
      `SELECT c.branch_id, e.class_id, p.subject_id, s.section_id
         FROM exam_paper p
         JOIN exam e ON e.id = p.exam_id
         JOIN class c ON c.id = e.class_id
         JOIN student s ON s.id = $2
        WHERE p.id = $1`,
      [proposal.entityId, studentId],
    );
    const place = rows[0];
    if (!place) throw new NotFoundException(NOT_HERE);
    const reach = await paperReach(client, userId, {
      branchId: place.branch_id,
      classId: place.class_id,
      subjectId: place.subject_id,
    });
    if (!reachesSection(reach, place.section_id)) throw new NotFoundException(NOT_HERE);
  }

  async stale(client: PoolClient, context: DecisionContext): Promise<string | null> {
    const { proposal } = context;
    const changed = await this.marks.markChangedSince(
      client,
      proposal.entityId,
      String(proposal.payload['studentId']),
      proposal.createdAt,
    );
    return changed ? 'This child’s mark was entered or changed after the model read the sheet.' : null;
  }

  async apply(client: PoolClient, audit: AuditRecorder, context: DecisionContext): Promise<Applied> {
    const { proposal, userId } = context;
    const entry = readEntry(proposal.payload);
    await this.consent.require(client, entry.studentId, 'ai_answer_sheet_reading');
    const { markId, paper } = await this.marks.enterFromProposal(
      client,
      audit,
      userId,
      proposal.entityId,
      entry,
      proposal.id,
    );
    const said = entry.absent ? 'absent' : `${entry.marks} of ${paper.totalMarks}`;
    return {
      entityType: 'exam_mark',
      entityId: markId,
      summary: `${paper.subjectName} (${paper.examName}): ${said}, from a confirmed answer-sheet read`,
      detail: {
        paperId: paper.id,
        studentId: entry.studentId,
        marks: entry.absent ? null : (entry.marks ?? null),
        absent: entry.absent === true,
        totalMarks: paper.totalMarks,
      },
    };
  }
}

/** The payload as a MarkEntry, or a 422 the person can act on: reject it. */
function readEntry(payload: Record<string, unknown>): MarkEntry {
  const { studentId, marks, absent, remark } = payload;
  const bad = (why: string): never => {
    throw new UnprocessableEntityException(`${why} Reject it instead.`);
  };
  if (typeof studentId !== 'string' || !UUID.test(studentId)) bad('This read names no child.');
  if (absent !== undefined && typeof absent !== 'boolean') bad('This read’s absent flag is not true or false.');
  if (marks !== undefined && marks !== null && (typeof marks !== 'number' || !Number.isFinite(marks))) {
    bad('This read’s mark is not a number.');
  }
  if (remark !== undefined && remark !== null && (typeof remark !== 'string' || remark.length > 500)) {
    bad('This read’s remark is not a short text.');
  }
  return {
    studentId,
    ...(absent === true ? { absent: true } : {}),
    ...(typeof marks === 'number' ? { marks } : {}),
    ...(typeof remark === 'string' ? { remark } : {}),
  } as MarkEntry;
}
