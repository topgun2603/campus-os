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
 *   payload      { studentId, marks?, absent?, remark? }, and from S4-AI-05's
 *                pipeline also scanId, questions[] {number, maxMarks,
 *                marks|null, confidence, region, needsReview}, totalMismatch
 *
 * Confirming it is entering one mark: MarksService's own path, with its rules
 * - a sealed paper, a sheet still being entered, a mark within the paper's
 * total, a child in the class and in the confirmer's reach - and its own audit
 * events, plus the mark's pointer back at the proposal (0105).
 *
 * A read with questions is reviewed, not just accepted (S4-AI-05): the
 * teacher answers every flagged question with a correction and confirms the
 * total when the sheet's own total disagreed, and the mark entered is the sum
 * of the questions as confirmed. What the model read and what the teacher
 * confirmed are both kept, on `applied` - the proposal is never edited - and
 * the scan the read came from must be this pupil's sheet for this paper.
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
  readonly correctable = true;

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

  /** A read from a scan (S4-AI-05) must be of this pupil's sheet for this paper. */
  private async checkScan(client: PoolClient, proposal: DecisionContext['proposal'], studentId: string): Promise<void> {
    const scanId = proposal.payload['scanId'];
    if (scanId !== undefined) {
      if (typeof scanId !== 'string' || !UUID.test(scanId)) {
        throw new UnprocessableEntityException('This read names no scan. Reject it instead.');
      }
      const { rows: scans } = await client.query(
        'SELECT 1 FROM answer_sheet_scan WHERE id = $1 AND paper_id = $2 AND student_id = $3',
        [scanId, proposal.entityId, studentId],
      );
      if (!scans.length) {
        throw new UnprocessableEntityException(
          'This read is of a scan that is not this pupil’s sheet for this paper. Reject it instead.',
        );
      }
    }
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
    const base = readEntry(proposal.payload);
    const reviewed = reviewQuestions(proposal.payload, context);
    if (!reviewed && (context.corrections !== undefined || context.total !== undefined)) {
      throw new UnprocessableEntityException(
        'This read has no per-question marks to correct. Confirm it as read, or reject it.',
      );
    }
    const entry: MarkEntry = reviewed ? { studentId: base.studentId, marks: reviewed.total } : base;
    if (!entry.absent && entry.marks === undefined) {
      throw new UnprocessableEntityException('This read has no mark to enter. Reject it instead.');
    }
    await this.consent.require(client, entry.studentId, 'ai_answer_sheet_reading');
    await this.checkScan(client, proposal, entry.studentId);
    const { markId, paper } = await this.marks.enterFromProposal(
      client,
      audit,
      userId,
      proposal.entityId,
      entry,
      proposal.id,
    );
    const said = entry.absent ? 'absent' : `${entry.marks} of ${paper.totalMarks}`;
    const corrected = reviewed?.questions.filter((q) => q.corrected).length ?? 0;
    return {
      entityType: 'exam_mark',
      entityId: markId,
      summary:
        `${paper.subjectName} (${paper.examName}): ${said}, from a confirmed answer-sheet read` +
        (corrected ? `, ${corrected} question(s) corrected` : ''),
      detail: {
        paperId: paper.id,
        studentId: entry.studentId,
        marks: entry.absent ? null : (entry.marks ?? null),
        absent: entry.absent === true,
        totalMarks: paper.totalMarks,
        ...(reviewed
          ? {
              scanId: proposal.payload['scanId'] ?? null,
              questions: reviewed.questions,
              corrected,
              readTotal: proposal.payload['readTotal'] ?? null,
              writtenTotal: proposal.payload['writtenTotal'] ?? null,
            }
          : {}),
      },
    };
  }
}

interface ReviewedQuestion {
  readonly number: string;
  /** What the model read; null when it found no legible mark. */
  readonly read: number | null;
  readonly confirmed: number;
  readonly corrected: boolean;
  readonly flagged: boolean;
}

/** Marks are numeric(6, 2), and a board's moderation produces quarters (0038). */
const isQuarter = (n: number): boolean => Math.abs(n * 4 - Math.round(n * 4)) < 1e-9;

/**
 * The read's questions, with the teacher's corrections applied, or null for a
 * read with no per-question marks (one filed before S4-AI-05's shape).
 *
 * The review is the primary flow: every question the read flagged - under
 * the confidence floor, or no legible mark - must be answered by a
 * correction, at the teacher's value even when it agrees with the model's,
 * and a total the sheet's own total disagreed with must be confirmed by the
 * teacher in `total`. A confirm that skips either is refused, and nothing is
 * decided.
 */
function reviewQuestions(
  payload: Record<string, unknown>,
  context: DecisionContext,
): { questions: ReviewedQuestion[]; total: number } | null {
  const raw = payload['questions'];
  if (!Array.isArray(raw)) return null;
  const bad = (why: string): never => {
    throw new UnprocessableEntityException(why);
  };

  const questions = raw.map((q: unknown) => {
    const row = (q ?? {}) as Record<string, unknown>;
    const number = row['number'];
    const max = row['maxMarks'];
    const marks = row['marks'];
    if (typeof number !== 'string' || typeof max !== 'number' || (marks !== null && typeof marks !== 'number')) {
      bad('This read’s questions are not in the shape a read has. Reject it instead.');
    }
    return {
      number: number as string,
      max: max as number,
      read: marks as number | null,
      flagged: row['needsReview'] === true || marks === null,
    };
  });

  const corrections = new Map<string, number>();
  for (const c of context.corrections ?? []) {
    const q = questions.find((x) => x.number === c.question);
    if (!q) return bad(`There is no question ${c.question} in this read.`);
    if (corrections.has(c.question)) bad(`Question ${c.question} is corrected twice.`);
    if (c.marks > q.max) bad(`Question ${c.question} is out of ${q.max}; ${c.marks} is more than that.`);
    if (!isQuarter(c.marks)) bad(`${c.marks} is not a mark: marks go in halves or quarters at most.`);
    corrections.set(c.question, c.marks);
  }

  const unanswered = questions.filter((q) => q.flagged && !corrections.has(q.number)).map((q) => q.number);
  if (unanswered.length) {
    bad(
      `Question(s) ${unanswered.join(', ')} were flagged for review. Check each against the scan ` +
        'and send its mark in corrections - the same mark if the read was right - to confirm.',
    );
  }

  const reviewed: ReviewedQuestion[] = questions.map((q) => {
    const confirmed = corrections.get(q.number) ?? (q.read as number);
    return {
      number: q.number,
      read: q.read,
      confirmed,
      corrected: q.read === null || Math.abs(confirmed - q.read) > 1e-9,
      flagged: q.flagged,
    };
  });
  // In quarters, so the sum is exact.
  const total = Math.round(reviewed.reduce((sum, q) => sum + q.confirmed, 0) * 4) / 4;

  if (payload['totalMismatch'] === true && context.total === undefined) {
    bad(
      `The total written on the sheet (${typeof payload['writtenTotal'] === 'number' ? payload['writtenTotal'] : 'none'}) did not match the ` +
        `questions read. Check the sheet, and confirm the total - ${total} as the questions stand now.`,
    );
  }
  if (context.total !== undefined && Math.abs(context.total - total) > 1e-9) {
    bad(`The questions as confirmed come to ${total}, not ${context.total}. Correct a question or the total.`);
  }
  return { questions: reviewed, total };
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
