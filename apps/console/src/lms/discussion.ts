import type { ChatMember } from './lms.source.js';
import type { Colleague, CourseLearner } from './courses.source.js';

/**
 * Who is in a course's discussion and who is not yet, read from what the API
 * already says (S3-WEB-08).
 *
 * Seated is the channel's roster: the seats that have not ended. S3-API-17
 * seats a child as a learner only when they have a login of their own, and
 * their guardians as observers who read and do not post.
 *
 * Waiting is the children on the course with no seat of their own - which,
 * by that rule, is a child the school has not given a login. They are read
 * from the course's progress report, matched to the roster by the student a
 * seat is held for. The report lists enrolments, so a child who is on the
 * course only by a purchase does not appear here until the API lists them;
 * the screen says the list is of enrolled children.
 */
export interface Seats {
  moderators: ChatMember[];
  staff: ChatMember[];
  learners: ChatMember[];
  guardians: ChatMember[];
}

/** The current seats, by what they are. A seat that ended is history, not membership. */
export function seatsOf(members: readonly ChatMember[]): Seats {
  const current = members.filter((m) => !m.leftAt);
  return {
    moderators: current.filter((m) => m.memberRole === 'moderator'),
    staff: current.filter((m) => m.partyKind === 'staff' && m.memberRole !== 'moderator'),
    learners: current.filter((m) => m.partyKind === 'student' && m.memberRole !== 'moderator'),
    guardians: current.filter((m) => m.partyKind === 'guardian' && m.memberRole !== 'moderator'),
  };
}

export interface Waiting {
  learner: CourseLearner;
  /** Whether a guardian is seated on this child's behalf, reading for them. */
  guardianSeated: boolean;
}

/** On the course and not withdrawn, with no seat of their own. */
export function waitingOf(learners: readonly CourseLearner[], members: readonly ChatMember[]): Waiting[] {
  const current = members.filter((m) => !m.leftAt);
  const seated = new Set(
    current.filter((m) => m.partyKind === 'student').map((m) => m.onBehalfOfStudentId ?? null),
  );
  const watched = new Set(
    current.filter((m) => m.partyKind === 'guardian').map((m) => m.onBehalfOfStudentId ?? null),
  );
  return learners
    .filter((l) => l.enrolmentStatus !== 'withdrawn' && !seated.has(l.studentId))
    .map((learner) => ({ learner, guardianSeated: watched.has(learner.studentId) }))
    .sort((a, b) => a.learner.studentName.localeCompare(b.learner.studentName));
}

/** The person opening it first - the ordinary case - then everybody else once. */
export function moderatorChoices(me: Colleague, colleagues: readonly Colleague[]): Colleague[] {
  return [me, ...colleagues.filter((c) => c.userId !== me.userId)];
}
