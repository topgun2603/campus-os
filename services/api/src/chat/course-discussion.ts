import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';

/**
 * What the database did to a course discussion's roster inside this
 * transaction, put on the record beside the act that caused it.
 *
 * The seating is not done here. 0052 does it in triggers on the tables the
 * facts live in - an entitlement revoked by a refund, an enrolment written or
 * withdrawn, a child leaving the school - so that every path that changes who
 * is on a course moves the discussion's roster, including the webhook and
 * whatever is written next year. What a trigger cannot do is write the audit
 * event, because the actor and the recorder belong to the request. So the
 * triggers keep a transaction-local tally, and the handler that caused them
 * reads it here and says, in the same transaction, "and two seats ended".
 *
 * The class groups of a section (0306) share the tally: their triggers move
 * seats on the same facts - a child leaving the school, a guardian linked -
 * and the handlers that already put course seats on the record put theirs
 * there too.
 *
 * Reading the tally resets it, so two calls in one transaction never report
 * the same seat twice. Nothing is recorded when nothing moved - which is every
 * course without a discussion.
 */
export interface DiscussionSeatMoves {
  readonly seated: number;
  readonly unseated: number;
}

/**
 * What the seats moved because of: a course (an enrolment, a payment, a
 * refund), a child (leaving the school) or a section (a new class teacher,
 * whose class groups follow - 0306), which is where a reader of the trail
 * will look for it.
 */
export interface DiscussionSeatCause {
  readonly entityType: 'course' | 'student' | 'section';
  readonly entityId: string;
  readonly branchId?: string | undefined;
}

export async function recordDiscussionSeats(
  client: PoolClient,
  audit: AuditRecorder,
  subject: DiscussionSeatCause,
  cause: string,
): Promise<DiscussionSeatMoves> {
  const { rows } = await client.query<{ seated: number; unseated: number }>(
    'SELECT seated, unseated FROM chat_course_seat_changes()',
  );
  const moves = { seated: rows[0]?.seated ?? 0, unseated: rows[0]?.unseated ?? 0 };

  if (moves.seated || moves.unseated) {
    audit({
      action: 'course_discussion.seats_followed',
      entityType: subject.entityType,
      entityId: subject.entityId,
      branchId: subject.branchId,
      summary:
        `${moves.seated} seat${moves.seated === 1 ? '' : 's'} taken and ` +
        `${moves.unseated} ended in course discussions and class groups, following ${cause}`,
      after: { ...moves, cause },
    });
  }

  return moves;
}
