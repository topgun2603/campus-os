import { ConflictException, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';

/**
 * The timetable's constraints, each with the sentence a person reads.
 *
 * 0032 made the clashes the schema's job - a section in two lessons, a teacher
 * in two rooms, a room holding two sections - so the API's job is to say
 * which one happened, in words, rather than to check first and race. A
 * constraint not named here is a bug, and stays a 500 so that it is noticed.
 */
const SENTENCES: Record<string, string> = {
  timetable_entry_one_per_section_slot: 'That section already has a lesson then.',
  timetable_entry_teacher_not_twice: 'That teacher is already teaching another lesson then.',
  timetable_entry_room_not_twice: 'That room already holds another lesson then.',
  timetable_entry_period_teaches:
    'That period is not a teaching period of this campus’s bell schedule.',
  timetable_entry_period_kind_teaching:
    'That period has lessons in it, so it cannot become a break. Move them first.',
  timetable_entry_subject_same_tenant: 'No such subject.',
  timetable_entry_teacher_fk: 'No such member of staff.',
  period_ordinal_unique: 'This campus already has a period with that number that year.',
  period_no_overlap: 'That period overlaps another period of the same day.',
  period_times_ordered: 'A period has to end after it starts.',
  substitution_covers_that_lesson:
    'A cover is arranged for this lesson. Cancel the cover before moving the lesson.',
  substitution_period_fk: 'Covers have been arranged in that period, so it cannot be removed.',
  substitution_one_per_lesson: 'A cover is already arranged for that lesson on that day.',
  substitution_substitute_not_twice: 'That person is already covering another lesson then.',
  substitution_not_self_cover: 'A teacher cannot cover their own lesson.',
  substitution_leave_fk: 'No such leave request.',
  substitution_substitute_fk: 'No such member of staff.',
};

const CONSTRAINT_CODES = new Set(['23505', '23503', '23514', '23P01']);

/** The constraint a failed statement broke, as a 409 - or the error itself. */
export function explainConstraint(error: unknown): unknown {
  const failure = error as { code?: string; constraint?: string };
  if (!failure.code || !CONSTRAINT_CODES.has(failure.code)) return error;
  const sentence = failure.constraint ? SENTENCES[failure.constraint] : undefined;
  return sentence ? new ConflictException(sentence) : error;
}

/** Runs one statement and turns a named constraint into its sentence. */
export async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw explainConstraint(error);
  }
}

/**
 * One row, or a 404 in the school's own words.
 *
 * Another school's id and one that was never issued both find nothing under
 * row level security, and they must look identical from outside.
 */
export async function one<T extends object>(
  client: PoolClient,
  sql: string,
  params: unknown[],
  missing: string,
): Promise<T> {
  const { rows } = await client.query<T>(sql, params);
  const first = rows[0];
  if (!first) throw new NotFoundException(missing);
  return first;
}
