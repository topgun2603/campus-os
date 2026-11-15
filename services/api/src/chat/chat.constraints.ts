import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { HttpException } from '@nestjs/common';

/**
 * Turning the database's refusals into answers a client can act on.
 *
 * This file is the whole of the chat module's position on where the rules live:
 * **the rules are in 0035, 0044, 0052, 0056 and 0058-0062, and nothing here
 * re-states them.** Every safeguarding invariant - no second child in a one-to-one
 * channel, no channel of children without an adult, no posting by an observer
 * or a stranger, no message in a channel nobody has accepted, no overwrite and
 * no edit past its window, no un-withdrawal - is an index, a CHECK or a trigger. A handler that checked the same things first would be a second
 * copy of the rule, and the day the two disagreed the one that mattered would
 * be the one in the comment nobody read.
 *
 * So the write is attempted and the refusal is translated. The cost is that a
 * refusal arrives as a constraint name; the benefit is that the rule cannot be
 * bypassed by a code path that forgot to ask - a replayed sync, a batch, a
 * later endpoint written by somebody who never read this file. A check that
 * races - "is there already a child in this channel" followed by an insert - is
 * not a check at all, and this is the kind of product where that race is two
 * children alone in a room.
 *
 * What a handler still does, and must: decide what the caller is *allowed to
 * attempt* - the module permission, the branch, whose channel this is. That is
 * authorisation, it is not expressible in a constraint, and it is upstream of
 * everything here.
 */

interface PgError {
  code?: string;
  constraint?: string;
  detail?: string;
  message?: string;
}

const pg = (error: unknown): PgError | null => {
  if (!error || typeof error !== 'object') return null;
  const candidate = error as PgError;
  return typeof candidate.code === 'string' ? candidate : null;
};

/**
 * Constraint name to answer.
 *
 * Keyed by the names 0035 raises with, which is why the migration sets
 * CONSTRAINT on its RAISE EXCEPTIONs rather than letting the message be the
 * only identification. A rename there and a miss here degrades to a 409 with
 * the database's own sentence in it - worse, and not wrong.
 */
const ANSWERS: Record<string, () => HttpException> = {
  // ---------------------------------------------------- a child is never alone
  chat_channel_member_one_child_in_a_direct_channel: () =>
    new ConflictException(
      'A one-to-one channel holds one pupil. There is no student-to-student private ' +
        'chat in this product, and a second child in this channel is not something the ' +
        'database will store.',
    ),
  chat_channel_needs_an_adult: () =>
    new ConflictException(
      'This channel would be left with parents or pupils in it and nobody from the ' +
        'school. Name a replacement member of staff on the same request - both happen in ' +
        'one transaction - or remove the children first. Nothing was changed.',
    ),
  // 0044: every seat proves what it claims, and a child's one-to-one is with
  // people linked to that child. 403, because each of these is somebody being
  // put where they are not entitled to be rather than a malformed request.
  chat_seat_staff_is_on_the_register: () =>
    new ForbiddenException(
      'A staff seat belongs to somebody on this school’s staff register - not suspended, ' +
        'not left, and never a pupil’s own login. Nothing was changed.',
    ),
  chat_seat_student_is_that_child: () =>
    new ForbiddenException(
      'A pupil seat belongs to that pupil’s own login. Nobody else sits in a channel as a ' +
        'child. Nothing was changed.',
    ),
  chat_seat_guardian_is_linked: () =>
    new ForbiddenException(
      'A guardian seat has to belong to one of that child’s guardians. Nothing was changed.',
    ),
  chat_direct_is_between_linked_people: () =>
    new ForbiddenException(
      'A one-to-one conversation with a child is only with their own teacher, with their own ' +
        'guardian watching. Anybody else talks to them in a moderated group.',
    ),
  chat_channel_moderator_is_staff: () =>
    new ForbiddenException(
      'Only a member of staff on this school’s register moderates a channel.',
    ),
  chat_message_author_seat_holds: () =>
    new ForbiddenException(
      'Your seat in this conversation no longer holds - you are no longer on the staff ' +
        'register, or no longer linked to the child it is about - so you cannot post in it.',
    ),
  chat_message_room_has_an_adult: () =>
    new ConflictException(
      'This conversation has parents or pupils in it and no current member of staff, so it ' +
        'carries no messages until the school seats one.',
    ),
  // 0052: a course discussion seats the children on the course and their
  // guardians, and nobody else who is not staff.
  chat_course_seat_is_earned: () =>
    new ForbiddenException(
      'A course discussion seats the children on the course - with a seat or an enrolment - ' +
        'and their guardians. That child is not on this course. Nothing was changed.',
    ),
  chat_course_guardian_observes: () =>
    new ForbiddenException(
      'A guardian reads a course discussion and does not post in it: it holds other people’s ' +
        'children. Seat them as an observer. Nothing was changed.',
    ),
  // 0306: a class group seats its own section's pupils (Pupils) or their
  // guardians (Parents), beside the staff who teach it.
  chat_section_seat_fits_audience: () =>
    new ForbiddenException(
      'A section’s Pupils group seats its pupils and its Parents group their guardians, beside ' +
        'the staff who teach it. Neither seats the other’s people. Nothing was changed.',
    ),
  chat_section_seat_is_earned: () =>
    new ForbiddenException(
      'A class group seats the pupils enrolled in its section, or their guardians. That child ' +
        'is not a pupil of this section. Nothing was changed.',
    ),
  chat_channel_audience_is_fixed: () =>
    new ConflictException(
      'A class group stays the parents’ or the pupils’ group it was opened as. Open the ' +
        'section’s other group instead.',
    ),
  chat_channel_one_per_section_audience: () =>
    new ConflictException(
      'That section already has this class group. Open it with ' +
        'POST /v1/chat/sections/{sectionId}/groups, which returns the one there is.',
    ),
  chat_course_author_still_learns: () =>
    new ForbiddenException(
      'You are no longer on this course - the seat ended with a refund, a withdrawal or ' +
        'leaving the school - so you cannot post in its discussion.',
    ),
  chat_message_report_reporter_was_there: () =>
    new ForbiddenException('Only somebody who was in this conversation can report a message in it.'),
  // 0056: a seat that ended reads, and so reports, replies to and marks read,
  // only what came before it ended - and never a gap between two seats. 404,
  // the same answer as a message that does not exist: "it was said after you
  // left" is itself something the room said after you left.
  chat_message_report_reporter_saw_it: () => new NotFoundException('No such message.'),
  chat_seat_watermark_was_read: () => new NotFoundException('No such message.'),
  // 0059: the delivered watermark, held to the same rule as read.
  chat_seat_watermark_delivered: () => new NotFoundException('No such message.'),
  chat_message_reply_was_readable: () =>
    new NotFoundException('No such message to reply to.'),
  // 0058: a seat that has ended posts nothing written after the end, and a
  // message written before it only within the grace window. 403, and final: a
  // client holding this in its offline queue drops it rather than retrying,
  // because no retry will ever land.
  chat_message_seat_has_ended: () =>
    new ForbiddenException(
      'Your place in this conversation has ended, so you cannot post in it. A message ' +
        'written before it ended is accepted only if it arrives within 15 minutes of the end. ' +
        'Nothing was sent.',
    ),
  // 0060: a message's attachments are uploads by its author into its channel,
  // each sent once, within the limits.
  chat_message_attachment_is_an_upload: () =>
    new BadRequestException(
      'A message’s attachments name files uploaded to this conversation by you, as ' +
        '{"id": …}. Upload the file first.',
    ),
  chat_message_attachment_sent_once: () =>
    new ConflictException('That file has already been sent in another message. Upload it again.'),
  chat_message_attachment_limit: () =>
    new BadRequestException('A message carries at most 10 files, and at most one voice note.'),
  // 0061: reacting and editing are writing, held to the rules a send is.
  chat_writer_has_a_live_seat: () =>
    new ForbiddenException(
      'You are no longer in this conversation, so you cannot react or edit in it. What you ' +
        'read before you left stays readable.',
    ),
  chat_writer_is_not_an_observer: () =>
    new ForbiddenException(
      'You read this conversation and do not write in it - reactions and edits included. A ' +
        'guardian observes; a reaction from them would be an adult talking to children who are ' +
        'not theirs.',
    ),
  chat_writer_channel_is_open: () =>
    new ConflictException('This conversation is not open, so nothing more is written in it.'),
  chat_writer_seat_holds: () =>
    new ForbiddenException(
      'Your seat in this conversation no longer holds - you are no longer on the staff ' +
        'register, linked to the child, or on the course - so you cannot write in it.',
    ),
  chat_reaction_message_is_readable: () =>
    new ConflictException('That message has been withdrawn, or is not yet delivered, and takes no reactions.'),
  chat_message_reaction_emoji_known: () =>
    new BadRequestException('A reaction is one of thumbs_up, heart, laugh, wow, sad or thanks.'),
  chat_edit_by_the_author: () => new ForbiddenException('You may edit only your own messages.'),
  chat_edit_message_stands: () =>
    new ConflictException('That message has been withdrawn, and a withdrawn message is not edited.'),
  chat_edit_within_the_window: () =>
    new ConflictException(
      'A message can be edited for fifteen minutes after it is sent. After that it is what it ' +
        'said - send a correction instead.',
    ),
  chat_edit_changes_something: () =>
    new ConflictException('That edit says what the message already says.'),
  chat_message_edit_says_something: () =>
    new BadRequestException('An edit says something, in 4000 characters or fewer.'),
  chat_message_edit_is_recorded: () =>
    new ConflictException('The text a message shows changes only by a recorded edit.'),
  chat_pin_by_a_moderator: () =>
    new ForbiddenException('Pinning a message is for the member of staff moderating this conversation.'),
  chat_pin_message_stands: () =>
    new ConflictException('A withdrawn message, or one quiet hours still hold, is not pinned.'),
  chat_message_report_reason_present: () =>
    new BadRequestException('A report says what was wrong, in 500 characters or fewer.'),

  chat_channel_member_only_staff_moderate: () =>
    new BadRequestException(
      'Only a member of staff moderates a channel. A parent or a pupil in that seat is ' +
        '"teacher-moderated" with the teacher taken out.',
    ),
  chat_channel_member_child_named_when_relevant: () =>
    new BadRequestException(
      'A pupil’s or a guardian’s seat names the child it is about; a staff seat does not. ' +
        'Without it, a guardian sits in a thread about nothing and the child’s own ' +
        'safeguarding report cannot find it.',
    ),
  chat_channel_member_one_seat: () =>
    new ConflictException(
      'That person already has a seat in this channel. Change the seat they have rather ' +
        'than adding a second one: two rows would make "observer or member" a question ' +
        'with two answers.',
    ),

  // ------------------------------------------------------------- who may post
  chat_message_author_is_a_member: () =>
    new ForbiddenException('You are not in this conversation, so you cannot post in it.'),
  chat_message_observer_may_not_post: () =>
    new ForbiddenException(
      'You read this thread and may not write in it. A guardian observes their child’s ' +
        'conversation with a teacher; posting would make every one-to-one a three-way ' +
        'conversation and the thread would stop being a record of what the two of them said.',
    ),
  chat_message_channel_is_moderated: () =>
    new ConflictException(
      'This channel is still waiting for a teacher to take it on, and carries no messages ' +
        'until one has. That is what "needs a teacher" means.',
    ),
  chat_message_channel_is_visible: () => new NotFoundException('No such channel.'),

  // ----------------------------------------------------------- once it is sent
  chat_message_is_final: () =>
    new ConflictException(
      'A message is what it said. There is no edit - send a correction, which leaves both ' +
        'what was said and what was meant.',
    ),
  chat_message_withdrawal_is_one_way: () =>
    new ConflictException(
      'That message has been withdrawn and cannot be reinstated. Its body is intact and ' +
        'readable to a role that holds the grant for it.',
    ),
  chat_message_withdrawal_is_explained: () =>
    new BadRequestException(
      'A withdrawal says why. A tombstone with no reason is the row a safeguarding review ' +
        'cannot use.',
    ),

  // -------------------------------------------------------------- the channel
  chat_channel_open_has_moderator: () =>
    new ConflictException(
      'A channel cannot be open without a member of staff accountable for it. Name a ' +
        'moderator, which is also what opens it.',
    ),
  chat_channel_one_per_section: () =>
    new ConflictException(
      'That class already has its group. Two of them is how half a class ends up in a ' +
        'thread nobody else can see.',
    ),
  chat_channel_section_matches_kind: () =>
    new BadRequestException(
      'A section channel names a section, and no other kind may. A group pointed at a ' +
        'class would appear in that class’s thread list and be governed by none of its rules.',
    ),
  chat_channel_kind_known: () => new BadRequestException('That is not a kind of channel.'),
  chat_channel_one_per_course: () =>
    new ConflictException(
      'That course already has its discussion. Two would split its learners between threads ' +
        'that each look like the real one.',
    ),
  chat_channel_course_is_fixed: () =>
    new ConflictException(
      'A course discussion stays the discussion of its course. Open one on the other course ' +
        'instead.',
    ),
  chat_channel_course_is_moderated: () =>
    new ConflictException(
      'A course discussion is opened by a member of staff who moderates it, and never waits ' +
        'for one.',
    ),
  chat_channel_course_is_a_group: () =>
    new BadRequestException('A course discussion is a moderated group, not any other kind.'),
  // 0037. Reached only for a section of this school on another campus; another
  // school's section is chat_channel_section_same_tenant, which fires first.
  chat_channel_section_on_its_campus: () =>
    new BadRequestException(
      'That section is on another campus. A class group belongs to its section’s campus, ' +
        'so name that campus or a section on this one.',
    ),

  // ------------------------------------------------------------ the mechanics
  chat_message_says_something: () =>
    new BadRequestException(
      'A message says something or carries something. An empty one looks to a reader like ' +
        'the other person said nothing on purpose.',
    ),
  chat_attachment_quarantined: () =>
    new ConflictException('That file was quarantined and cannot be sent.'),
  chat_message_attachments_shape: () =>
    new BadRequestException('attachments is a list of file references.'),
  chat_message_client_ts_plausible: () =>
    new BadRequestException(
      'The device clock on this message is too far out to store - more than a year behind ' +
        'us, or in the future. That is a bug worth seeing rather than a row worth keeping.',
    ),
  chat_message_reply_not_self: () =>
    new BadRequestException('A message cannot reply to itself.'),
  chat_message_idempotency_key_present: () =>
    new BadRequestException('A send needs an idempotency key, so that a retry is one message.'),
  chat_message_author_label_present: () =>
    new BadRequestException('That account has no name to post under.'),
  chat_message_hold_is_in_the_future: () =>
    new ConflictException('Holding a message in the past is not holding it.'),
};

/** Composite foreign keys, which is how this schema refuses another school. */
const FOREIGN_KEYS: Record<string, () => HttpException> = {
  chat_channel_branch_same_tenant: () => new NotFoundException('No such campus.'),
  chat_channel_section_same_tenant: () => new NotFoundException('No such section.'),
  chat_channel_course_on_its_campus: () => new NotFoundException('No such course on that campus.'),
  chat_channel_moderator_same_tenant: () => new NotFoundException('No such member of staff.'),
  chat_channel_member_channel_same_tenant: () => new NotFoundException('No such channel.'),
  chat_channel_member_user_same_tenant: () => new NotFoundException('No such person.'),
  chat_channel_member_student_same_tenant: () => new NotFoundException('No such student.'),
  chat_message_channel_same_tenant: () => new NotFoundException('No such channel.'),
  chat_message_author_same_tenant: () => new NotFoundException('No such person.'),
  chat_message_reply_same_tenant: () =>
    new NotFoundException('The message being replied to is not in this school.'),
  chat_channel_member_last_read_same_tenant: () => new NotFoundException('No such message.'),
  chat_channel_member_last_delivered_same_tenant: () => new NotFoundException('No such message.'),
  chat_message_report_message_same_tenant: () => new NotFoundException('No such message.'),
  chat_message_reaction_message_same_tenant: () => new NotFoundException('No such message.'),
  chat_message_edit_message_same_tenant: () => new NotFoundException('No such message.'),
};

/**
 * The refusals worth a record even though nothing was written: somebody tried
 * to put a person where a child is and the database said no. Who tried, and
 * when, is what a safeguarding lead asks first.
 */
export const SAFEGUARDING_REFUSALS: ReadonlySet<string> = new Set([
  'chat_channel_needs_an_adult',
  'chat_seat_staff_is_on_the_register',
  'chat_seat_student_is_that_child',
  'chat_seat_guardian_is_linked',
  'chat_direct_is_between_linked_people',
  'chat_channel_moderator_is_staff',
  'chat_course_seat_is_earned',
  'chat_course_guardian_observes',
  'chat_section_seat_fits_audience',
  'chat_section_seat_is_earned',
]);

/**
 * The exception this refusal deserves, or null when it is not one of ours.
 *
 * Null rather than a generic 500-ish wrapper on purpose: an error this does not
 * recognise is a bug in the module, and swallowing it into a tidy 409 is how a
 * bug becomes a support ticket about chat being "a bit odd sometimes".
 */
export function translateChatError(error: unknown): HttpException | null {
  const failure = pg(error);
  if (!failure) return null;

  const name = failure.constraint ?? '';

  if (name in ANSWERS) return ANSWERS[name]!();
  if (name in FOREIGN_KEYS) return FOREIGN_KEYS[name]!();

  // The replay constraint, reached only when a caller sends the same key for a
  // different message - an insert without ON CONFLICT cannot happen here. The
  // send path handles the ordinary replay itself and never gets this far.
  if (name === 'chat_message_replay_key') {
    return new ConflictException(
      'That idempotency key has already been used for a different message. A key is the ' +
        'natural key of one send; reusing it for another would make a retry ambiguous.',
    );
  }

  // 23505 unique, 23514 check, 23503 foreign key, 23502 not null. A chat-shaped
  // one with no name we know still belongs to this module rather than to a
  // stack trace: the sentence the database raised is the most useful thing we
  // have, and a school's support call quotes it.
  if (
    (failure.code === '23505' || failure.code === '23514' || failure.code === '23503') &&
    name.startsWith('chat_')
  ) {
    return new ConflictException(failure.message ?? 'That change was refused.');
  }

  return null;
}

/** Rethrows as an HTTP answer when we recognise it, and as itself when we do not. */
export function rethrowChatError(error: unknown): never {
  const translated = translateChatError(error);
  throw translated ?? error;
}
