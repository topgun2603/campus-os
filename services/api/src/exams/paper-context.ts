import {
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { currentContext } from '../database/tenant-context';
import type { PaperPlace } from './exam-reach';

/** One answer for a paper out of reach and a paper that names nothing. */
export const NOT_PERMITTED_EXAM = 'Not permitted for this exam.';

export interface PaperRow extends PaperPlace {
  readonly id: string;
  readonly examId: string;
  readonly examName: string;
  readonly subjectName: string;
  readonly setLabel: string;
  readonly version: number;
  readonly status: string;
  readonly totalMarks: number;
}

/**
 * A paper, its exam, its class's campus and its subject, in one read.
 *
 * `lock` takes the paper FOR UPDATE, for a transition: two HODs pressing
 * sign-off at once must not both see in_review. An id that names no paper -
 * another school's under row level security, or nothing - is refused in the
 * words the guard uses, so this read cannot be used to ask either question.
 */
export async function loadPaper(
  client: PoolClient,
  paperId: string,
  lock = false,
): Promise<PaperRow> {
  const { rows } = await client.query<{
    id: string;
    exam_id: string;
    exam_name: string;
    subject_id: string;
    subject_name: string;
    set_label: string;
    version: number;
    status: string;
    total_marks: number;
    class_id: string;
    branch_id: string;
  }>(
    `SELECT p.id, p.exam_id, e.name AS exam_name, p.subject_id, sub.name AS subject_name,
            p.set_label, p.version, p.status, p.total_marks, e.class_id, c.branch_id
       FROM exam_paper p
       JOIN exam e ON e.id = p.exam_id
       JOIN class c ON c.id = e.class_id
       JOIN subject sub ON sub.id = p.subject_id
      WHERE p.id = $1
      ${lock ? 'FOR UPDATE OF p' : ''}`,
    [paperId],
  );
  const row = rows[0];
  if (!row) throw new ForbiddenException(NOT_PERMITTED_EXAM);
  return {
    id: row.id,
    examId: row.exam_id,
    examName: row.exam_name,
    subjectId: row.subject_id,
    subjectName: row.subject_name,
    setLabel: row.set_label,
    version: row.version,
    status: row.status,
    totalMarks: row.total_marks,
    classId: row.class_id,
    branchId: row.branch_id,
  };
}

/**
 * The name that goes on a signature column.
 *
 * "Never committed without a named person." The label is the request's actor,
 * and a request with no actor is not one that may sign anything.
 */
export function actorLabel(): string {
  const context = currentContext();
  const label = context?.actorLabel ?? context?.userId;
  if (!label) throw new ForbiddenException('Not permitted.');
  return label;
}

/**
 * What a refusal from the database means to the person who caused it.
 *
 * The triggers in 0033 and 0037 say why in words, and those words are for
 * the person: "the paper's questions come to 74 marks and the blueprint says
 * 80" is exactly what the teacher needs to fix it. Anything this does not
 * recognise is rethrown, and becomes a 500 somebody looks at.
 */
export function examError(error: unknown): unknown {
  const failure = error as { code?: string; constraint?: string; message?: string };
  const message = failure.message ?? '';

  if (failure.code === '23514') {
    if (/locked|sealed|cannot be changed|cannot be deleted/.test(message)) {
      return new ConflictException(message);
    }
    if (failure.constraint === 'exam_window_ordered') {
      return new UnprocessableEntityException('An exam ends on or after the day it starts.');
    }
    if (failure.constraint === 'exam_paper_difficulty_mix_sums') {
      return new UnprocessableEntityException('The difficulty mix must add up to 100.');
    }
    if (failure.constraint === 'exam_paper_weightage_sums') {
      return new UnprocessableEntityException('The chapter weightage must add up to 100.');
    }
    if (failure.constraint === 'exam_paper_seal_outlasts_signoff') {
      return new UnprocessableEntityException('A paper is sealed until a day on or after its sign-off.');
    }
    if (failure.constraint === 'question_bank_item_mcq_has_options') {
      return new UnprocessableEntityException('A multiple-choice question has at least two options.');
    }
    // The triggers raise check_violation with a sentence and no constraint.
    if (!failure.constraint && message) return new UnprocessableEntityException(message);
    return new UnprocessableEntityException('That is not a value this record may hold.');
  }
  if (failure.code === '22P02' && /numeric|weightage/i.test(message)) {
    return new UnprocessableEntityException('Every chapter weightage is a number.');
  }
  if (failure.code === '23505') {
    if (failure.constraint === 'exam_unique_per_class') {
      return new ConflictException('This class already has an exam by that name this year.');
    }
    if (failure.constraint === 'exam_paper_version_unique') {
      return new ConflictException('Somebody else made the next version of this paper first.');
    }
    if (failure.constraint === 'exam_paper_item_ordinal_unique') {
      return new ConflictException('Somebody else added a question at the same time. Try again.');
    }
    return new ConflictException('That already exists.');
  }
  if (failure.code === '23503') {
    if (failure.constraint?.includes('subject')) {
      return new UnprocessableEntityException('No such subject at this school.');
    }
    if (failure.constraint?.includes('bank_item')) {
      return new UnprocessableEntityException('No such question in this school’s bank.');
    }
    return new UnprocessableEntityException('That refers to something this school does not have.');
  }
  return error;
}

/** Runs `fn`, translating what the database refused. */
export async function translated<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw examError(error);
  }
}
