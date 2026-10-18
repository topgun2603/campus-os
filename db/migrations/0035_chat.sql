-- Chat: the channels a school talks in, who is in them, and every message
-- ever sent - including the ones somebody took back.
--
-- The handoff says almost nothing about chat as a table. What it does say is
-- said in the prototype's own words, and all three sentences are constraints
-- rather than features:
--
--   "No cross-school DMs · no student-to-student private chat · full
--    retention for audit"
--   "Subject channels are school-only and always teacher-moderated."
--   "1:1 chats with teachers are logged and your parent can read them."
--
-- plus, from the non-negotiables table in CLAUDE.md:
--
--   "Attendance, homework and chat queue locally with an idempotency key.
--    Replays must be safe."
--
-- Five decisions follow, and each one is the difference between a product a
-- school's safeguarding lead will sign off and a messaging app with a logo on
-- it.
--
-- **A child is never in a room without an adult from the school.** This is the
-- whole question. It is enforced two ways, because the two failure modes are
-- different: a partial unique index makes a second child in a one-to-one
-- channel impossible to write, and a deferred constraint trigger refuses, at
-- commit, any channel that has a parent or a child in it and nobody from the
-- school. The first catches "pupil DMs pupil", which is the guardrail the
-- product states out loud. The second catches the quieter one - the teacher
-- who was the only staff member in a group and has now left.
--
-- **An observer reads and does not write.** "Your parent can read them" means
-- a guardian sits in their child's thread with a teacher. If that membership
-- also let them post, every 1:1 would silently be a three-way conversation
-- and the thread would stop being evidence of what the teacher and the child
-- said to each other. member_role = 'observer' is a read-only seat, and a
-- trigger on chat_message - not a handler - is what makes it one.
--
-- **Full retention means the body is never overwritten and never removed.** A
-- withdrawn message keeps its text; deleted_at records that it was taken back,
-- by whom and why. There is no DELETE grant on any table here and a trigger
-- refuses any UPDATE that touches the body, the author, the channel or the
-- timestamps. A school investigating a complaint six months later cannot be
-- told the message is gone, and "the parent deleted it" is not an answer.
--
-- **Cross-school DMs are impossible rather than forbidden.** Every foreign key
-- in this file is composite and carries tenant_id, so a channel in one school
-- with a member from another is a constraint violation, with no policy and no
-- application code involved. Row level security is the second floor, not the
-- first.
--
-- **The message id is not the sort key.** 0001 says the mobile apps generate
-- ids offline and that v7 sorts by creation time - both true, and together
-- they mean a phone with a wrong clock mints an id that sorts into last
-- Tuesday. The feed orders by received_at, which is ours, and shows client_ts,
-- which is the device's claim. Same division of trust as attendance_mark.

-- ------------------------------------------------------------- the channels

/*
 * A place where messages happen. Four kinds, and the kind decides the rules.
 *
 *   direct       one-to-one, always involving somebody from the school. A
 *                parent and a class teacher; a child and a counsellor.
 *   section      the class group - "9-B". One per section, enforced below.
 *   group        a subject or interest group: "Board practice · Class 10".
 *                Teacher-moderated, which here means it has a moderator
 *                before it opens.
 *   announcement one-way, for notices. Writable by staff, readable by all its
 *                members; the read-only half is role_permission's job, not a
 *                column here.
 *
 * Named kinds rather than a Postgres enum type, for the reason 0013 gives at
 * more length: an enum type is a migration to extend, and the day a school
 * wants a 'house' channel nobody should be shipping DDL for it. A CHECK is a
 * one-line migration; an enum is an ALTER TYPE that cannot run in the same
 * transaction as the code using it.
 */
CREATE TABLE chat_channel (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  -- A channel belongs to a campus. A group principal talking to two campuses
  -- is two channels, deliberately: a message visible across branches would
  -- cross the scope every role_grant in this system is written in terms of.
  branch_id     uuid NOT NULL,

  kind          text NOT NULL,

  -- Which class group this is, for kind = 'section' and for nothing else.
  section_id    uuid,

  -- What it is called in the list. A direct channel's name is the other
  -- person, so the API may write one or leave it to the reader's side; it is
  -- still NOT NULL, because a row that renders as an empty line in a list of
  -- threads is a bug a school reports as "chat is broken".
  name          text NOT NULL,

  -- The one-line subject under the name.
  topic         text,

  /*
   * The member of staff accountable for this channel.
   *
   * "Always teacher-moderated" is this column plus the CHECK below. It is
   * nullable because the prototype shows a student-requested group sitting in
   * a "Needs a teacher" state before anyone takes it on - that channel exists,
   * is visible to staff, and carries no messages. Opening it is a member of
   * staff putting their name here.
   */
  moderator_user_id uuid,

  /*
   *   pending_moderator  created, nobody accountable yet, no messages allowed
   *   open               in use
   *   archived           finished. Readable forever; see the message trigger
   *                      for why a late sync may still land in one.
   *
   * There is no 'deleted'. A channel is the container for a record that must
   * survive, so the only way out is archived.
   */
  status        text NOT NULL DEFAULT 'pending_moderator',
  archived_at   timestamptz,

  created_by_user_id uuid,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chat_channel_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT chat_channel_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chat_channel_section_same_tenant
    FOREIGN KEY (tenant_id, section_id) REFERENCES section (tenant_id, id) ON DELETE RESTRICT,
  -- RESTRICT, not SET NULL: a channel whose moderator can vanish is a channel
  -- that quietly loses the person answerable for it. A teacher who leaves is
  -- disabled on app_user and replaced here by hand, which is a decision
  -- somebody makes rather than a side effect of a DELETE.
  CONSTRAINT chat_channel_moderator_same_tenant
    FOREIGN KEY (tenant_id, moderator_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chat_channel_creator_same_tenant
    FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (created_by_user_id),

  CONSTRAINT chat_channel_tenant_scoped_key UNIQUE (tenant_id, id),

  /*
   * The target of chat_channel_member's kind reference.
   *
   * Redundant with the primary key, and the reason a membership row can carry
   * a copy of the channel's kind that cannot disagree with it. That copy is
   * what lets the safeguarding rule below be a unique index rather than a
   * trigger - see chat_channel_member.channel_kind.
   */
  CONSTRAINT chat_channel_kind_key UNIQUE (tenant_id, id, kind),

  CONSTRAINT chat_channel_kind_known
    CHECK (kind IN ('direct', 'section', 'group', 'announcement')),
  CONSTRAINT chat_channel_status_known
    CHECK (status IN ('pending_moderator', 'open', 'archived')),

  -- A section channel is about a section; nothing else is. Both directions,
  -- because a 'group' pointed at 9-B would appear in that section's thread
  -- list and be governed by none of the section channel's rules.
  CONSTRAINT chat_channel_section_matches_kind
    CHECK ((kind = 'section') = (section_id IS NOT NULL)),

  -- "Always teacher-moderated", as a thing the database knows. A channel may
  -- wait for a moderator; it may not be open without one.
  --
  -- Archived is exempt as well as pending, because the group nobody ever took
  -- on is exactly the one a school wants to clear off the list - and requiring
  -- a moderator to archive it would mean naming a teacher to a channel in
  -- order to close it.
  CONSTRAINT chat_channel_open_has_moderator
    CHECK (status <> 'open' OR moderator_user_id IS NOT NULL),

  -- "It is archived" and "it was archived on the 3rd" are the same fact, and
  -- a row that holds one without the other makes the archive list wrong.
  CONSTRAINT chat_channel_archived_at_matches_status
    CHECK ((status = 'archived') = (archived_at IS NOT NULL)),

  CONSTRAINT chat_channel_name_present CHECK (btrim(name) <> '')
);

COMMENT ON TABLE chat_channel IS
  'A conversation. Never deleted - archived, because its messages are a record the school has to keep.';
COMMENT ON COLUMN chat_channel.moderator_user_id IS
  'The staff member accountable. Required before the channel may be open.';

CREATE TRIGGER chat_channel_set_updated_at BEFORE UPDATE ON chat_channel
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One class group per section. Two "9-B" channels is how half a class ends up
-- in a thread nobody else can see, with no way to tell which one is the real
-- one. A partial unique index because section_id is NULL for every other kind.
CREATE UNIQUE INDEX chat_channel_one_per_section
  ON chat_channel (tenant_id, section_id)
  WHERE section_id IS NOT NULL;

-- The channel list on a campus, grouped by state.
CREATE INDEX chat_channel_branch_idx ON chat_channel (tenant_id, branch_id, status);

-- "What am I moderating" - the teacher's own list, and the queue of groups
-- waiting for somebody to take them on.
CREATE INDEX chat_channel_moderator_idx
  ON chat_channel (tenant_id, moderator_user_id)
  WHERE moderator_user_id IS NOT NULL;

-- --------------------------------------------------------------- membership

/*
 * Who is in a channel, in what capacity, and about which child.
 *
 * No branch_id: a membership's campus is its channel's, and a second copy
 * could disagree with it.
 *
 * party_kind is a declaration the API makes, not something the database can
 * verify, and that is worth being honest about rather than papering over.
 * There is no link from `student` to `app_user` anywhere in this schema - a
 * child's login does not exist as a row that can be joined - so the database
 * cannot be shown that a given user is a pupil. What it CAN do is enforce the
 * consequences of the declaration, which is what the index and the trigger
 * below do, and refuse a membership that names a child from another school,
 * which the composite foreign key does. The gap is recorded in the report for
 * this item; closing it is a change to 0006's student table, not to this file.
 */
CREATE TABLE chat_channel_member (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id    uuid NOT NULL,
  channel_id   uuid NOT NULL,
  user_id      uuid NOT NULL,

  /*
   * A copy of the channel's kind, held correct by a foreign key.
   *
   * Denormalised on purpose, and the foreign key is what makes that safe: it
   * points at chat_channel (tenant_id, id, kind), so this column cannot say
   * 'group' about a channel that says 'direct'. The reason it is here at all
   * is that "at most one child in a one-to-one channel" is a rule across rows
   * of this table, and a unique index can only see columns of this table. With
   * the kind here it is an index; without it, it is a trigger that fires on
   * every join and leave in the school.
   */
  channel_kind text NOT NULL,

  /*
   * 'staff' | 'student' | 'guardian'.
   *
   * The safeguarding question in one column: who is in this room. 'staff' is
   * somebody the school employs and is accountable for; the other two are the
   * people the school is accountable TO.
   */
  party_kind   text NOT NULL,

  /*
   * 'member' | 'moderator' | 'observer'.
   *
   * observer is the seat a parent takes in their child's thread with a
   * teacher: they read it and they cannot write in it. Enforced on the message
   * rather than here, because the rule is about posting.
   */
  member_role  text NOT NULL DEFAULT 'member',

  /*
   * The child this membership is about.
   *
   * Set for a pupil (themselves) and for a guardian (their child), and NULL
   * for staff. It is what makes "every channel that concerns this child" a
   * query - which is the first thing anybody asks when a complaint arrives,
   * and which a membership table keyed only on user_id cannot answer, because
   * a parent of three children would be indistinguishable in all three
   * threads.
   */
  on_behalf_of_student_id uuid,

  -- How far this person has read, as a message id. v7 ids sort by time, so
  -- "unread" is `id > last_read_message_id` - one index scan rather than a
  -- join against a receipts table with a row per person per message.
  last_read_message_id uuid,

  joined_at    timestamptz NOT NULL DEFAULT now(),

  /*
   * When they left, or NULL while they are in it.
   *
   * A membership row is never deleted. Who could read a message when it was
   * sent is part of the record the school has to keep, and a removed row
   * answers that question with silence. Rejoining clears this column; the
   * trade-off is that repeated joins and leaves collapse into one row, which
   * is a gap worth knowing about and not worth a history table yet.
   */
  left_at      timestamptz,

  CONSTRAINT chat_channel_member_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,

  -- Three columns, so the kind travels with the reference. CASCADE because a
  -- channel that somehow is deleted takes its roster with it - and it cannot
  -- be deleted while it holds messages, which chat_message's RESTRICT ensures.
  CONSTRAINT chat_channel_member_channel_same_tenant
    FOREIGN KEY (tenant_id, channel_id, channel_kind)
    REFERENCES chat_channel (tenant_id, id, kind) ON DELETE CASCADE,

  -- RESTRICT, not CASCADE. Deleting the account must not quietly erase the
  -- fact that this person was in a channel with a child.
  CONSTRAINT chat_channel_member_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chat_channel_member_student_same_tenant
    FOREIGN KEY (tenant_id, on_behalf_of_student_id) REFERENCES student (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT chat_channel_member_tenant_scoped_key UNIQUE (tenant_id, id),
  -- One seat per person per channel. Without it, "is this parent an observer
  -- or a member" has two answers and the posting rule picks whichever row the
  -- planner reaches first.
  CONSTRAINT chat_channel_member_one_seat UNIQUE (channel_id, user_id),

  CONSTRAINT chat_channel_member_party_known
    CHECK (party_kind IN ('staff', 'student', 'guardian')),
  CONSTRAINT chat_channel_member_role_known
    CHECK (member_role IN ('member', 'moderator', 'observer')),

  /*
   * A staff seat is about nobody's child; a pupil's or a parent's always names
   * one.
   *
   * Both directions. The forward half is what makes the safeguarding query
   * complete - a guardian seat with no child named would be a parent in a
   * thread about nothing, invisible to "every channel concerning this pupil".
   * The reverse half stops a teacher's seat being tagged with a child and
   * dragging staff into that same report.
   */
  CONSTRAINT chat_channel_member_child_named_when_relevant
    CHECK ((party_kind = 'staff') = (on_behalf_of_student_id IS NULL)),

  -- Only the school moderates. A parent or a pupil holding the moderator seat
  -- is "teacher-moderated" with the teacher taken out.
  CONSTRAINT chat_channel_member_only_staff_moderate
    CHECK (member_role <> 'moderator' OR party_kind = 'staff'),

  CONSTRAINT chat_channel_member_left_after_joined
    CHECK (left_at IS NULL OR left_at >= joined_at)
);

COMMENT ON TABLE chat_channel_member IS
  'Who is in a channel. Rows are never deleted; leaving sets left_at, because who could read a message is part of the record.';
COMMENT ON COLUMN chat_channel_member.channel_kind IS
  'A copy of chat_channel.kind, held correct by a composite foreign key so the safeguarding index can see it.';

/*
 * The guardrail the product states out loud: no student-to-student DMs.
 *
 * At most one current pupil seat in any one-to-one channel. A second one is
 * not refused by a handler that remembered to look - it cannot be written.
 * Scoped to left_at IS NULL so that a pupil who left and a pupil who replaced
 * them are not read as two children in the room at once.
 *
 * Note what this does NOT say: it does not require the other seat to be
 * staff. That half is the deferred trigger below, because "at least one" is a
 * minimum across rows and no index expresses one.
 */
CREATE UNIQUE INDEX chat_channel_member_one_child_in_a_direct_channel
  ON chat_channel_member (channel_id)
  WHERE channel_kind = 'direct' AND party_kind = 'student' AND left_at IS NULL;

-- "Which channels am I in" - the thread list, on every one of the three apps.
CREATE INDEX chat_channel_member_user_idx
  ON chat_channel_member (tenant_id, user_id)
  WHERE left_at IS NULL;

-- "Every channel that concerns this child" - the first query of a safeguarding
-- review, and the reason on_behalf_of_student_id exists.
CREATE INDEX chat_channel_member_child_idx
  ON chat_channel_member (tenant_id, on_behalf_of_student_id)
  WHERE on_behalf_of_student_id IS NOT NULL;

-- The roster, for the trigger below and for the members panel.
CREATE INDEX chat_channel_member_channel_idx
  ON chat_channel_member (tenant_id, channel_id);

-- -------------------------------------------------------------- the messages

/*
 * Every message ever sent, including the ones somebody took back.
 *
 * Not partitioned, unlike audit_event and attendance_mark, and the difference
 * is the query rather than the volume. Those two are read by date range and
 * pruned by dropping a partition; a chat thread is read by channel, newest
 * first, and under full retention nothing is ever pruned - so partitioning by
 * month would buy a constraint-exclusion win on a query nobody runs, while
 * costing the partition key a place in every unique index and in the
 * self-reference below. The index on (tenant_id, channel_id, received_at DESC)
 * is what serves the feed.
 */
CREATE TABLE chat_message (
  /*
   * Minted on the phone, before the server has ever seen the row - the reason
   * 0001 wrote a v7 generator instead of using a sequence. The DEFAULT is for
   * messages that originate server-side; an offline client supplies its own.
   *
   * Not trusted for ordering. See received_at.
   */
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  channel_id    uuid NOT NULL,

  -- No branch_id: the channel has one, and a copy here could disagree.

  author_user_id uuid NOT NULL,

  /*
   * What the author was called when they sent it.
   *
   * The same reason audit_event and admission_stage_event carry a label: a
   * record that only has a foreign key becomes unreadable the day the account
   * is renamed or removed, and "message from 4f3a-…" is not something a
   * safeguarding panel can work with. Kept beside the key, not instead of it.
   */
  author_label  text NOT NULL,

  body          text NOT NULL,

  -- References to objects in the file store, never the files. Same division as
  -- student.photo_key. Genuinely variable in shape, so jsonb earns its place
  -- here in a way it does not on the columns above.
  attachments   jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- A reply, for threading. Self-referential and tenant-scoped, so a reply
  -- cannot point at another school's message.
  reply_to_message_id uuid,

  /*
   * When the device says it was written. Untrusted, exactly as in
   * attendance_mark: it is a phone's clock, it can be days out, and nothing
   * orders by it. It is kept because a parent disputing a thread needs to see
   * what their own handset claimed, and because received_at - client_ts is how
   * long a school's messages spend sitting in a pocket.
   */
  client_ts     timestamptz NOT NULL,

  -- When we took delivery. Ours, trusted, and the sort key of the feed.
  received_at   timestamptz NOT NULL DEFAULT now(),

  /*
   * Quiet hours, made durable.
   *
   * "Messages queue outside 7 AM - 8 PM" is the gateway's rule (S3-API-04),
   * but the DECISION cannot live in the gateway: a message accepted at 21:40
   * has to still be held when a different Socket.IO instance picks the channel
   * up, or when the first one restarts. NULL means deliver now; a timestamp
   * means not before then. The window itself is a school's setting and is not
   * a column invented here.
   */
  deliver_after timestamptz,

  /*
   * What the device called this submission.
   *
   * Follows the precedent set by payment, sms_message and mandate_debit: a
   * text key supplied by the client, unique, with the insert written as ON
   * CONFLICT DO NOTHING so a replay is a no-op rather than an error.
   *
   * THE NATURAL KEY FOR A REPLAY, and it differs from attendance_mark's on
   * purpose. A mark is a fact about a slot - one pupil, one day, one period -
   * so the slot deduplicates it and the key only tells a replay from a
   * correction. A message has no slot: two identical "ok"s from the same
   * parent a minute apart are two real messages, and any natural key built out
   * of (channel, author, body, time) would either merge them or fail to merge
   * a genuine retry whose client clock had ticked. So for chat the idempotency
   * key IS the natural key, and the unique constraint below is what makes a
   * replayed send produce one row instead of two.
   *
   * Scoped to (tenant_id, author_user_id, idempotency_key) rather than
   * tenant-wide, which is where this departs from payment. The key is minted
   * on the sender's own device, so the sender is its natural namespace; a
   * tenant-wide space means two handsets that happen to agree on a key have
   * the second message silently swallowed, and the one that disappears belongs
   * to somebody who never retried anything. Channel_id is deliberately NOT in
   * the key: fewer columns is a stronger guarantee, and a client that retried
   * a send against the wrong channel must not succeed twice.
   */
  idempotency_key text NOT NULL,

  /*
   * Withdrawal, which is as far as "delete" goes here.
   *
   * There is no hard delete, no DELETE grant, and the body is never
   * overwritten - see chat_message_is_final() below, which refuses any update
   * that touches it. A withdrawn message keeps its text, and these three
   * columns record that it was taken back, by whom, and why.
   *
   * What a reader sees: the feed query selects WHERE deleted_at IS NULL and
   * renders "message withdrawn" from the tombstone, so a member never reads a
   * retracted body. The body itself stays available to a role that holds the
   * field-level grant for it - the same mechanism that gates
   * student.medical_notes, role_permission.field_mask, rather than a second
   * one invented here.
   *
   * Why it has to work this way: a school answering a safeguarding complaint
   * six months later cannot be told the message is gone, and "the sender
   * deleted it" is the exact circumstance in which somebody most wants to
   * read it. A hard delete would make the person being complained about the
   * one who decides what the evidence is.
   */
  deleted_at    timestamptz,
  deleted_by_user_id uuid,
  deleted_reason text,

  CONSTRAINT chat_message_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,

  -- RESTRICT: the channel cannot be dropped out from under its own record.
  -- Together with the absence of a DELETE grant, this is what makes "full
  -- retention" a property of the schema rather than a promise.
  CONSTRAINT chat_message_channel_same_tenant
    FOREIGN KEY (tenant_id, channel_id) REFERENCES chat_channel (tenant_id, id)
    ON DELETE RESTRICT,

  /*
   * RESTRICT on the author, which is a real constraint on the rest of the
   * product: a person who has ever written a message in a school cannot be
   * deleted, only disabled. That is the honest consequence of retention. A
   * CASCADE would let an account deletion take a thread with it, and SET NULL
   * would leave a conversation of anonymous voices - which is worse than
   * either, because it reads as a record while answering nothing.
   */
  CONSTRAINT chat_message_author_same_tenant
    FOREIGN KEY (tenant_id, author_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT chat_message_deleter_same_tenant
    FOREIGN KEY (tenant_id, deleted_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (deleted_by_user_id),
  CONSTRAINT chat_message_reply_same_tenant
    FOREIGN KEY (tenant_id, reply_to_message_id) REFERENCES chat_message (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT chat_message_tenant_scoped_key UNIQUE (tenant_id, id),

  -- The replay. One row per send, however many times the phone sends it.
  CONSTRAINT chat_message_replay_key
    UNIQUE (tenant_id, author_user_id, idempotency_key),

  CONSTRAINT chat_message_idempotency_key_present
    CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT chat_message_author_label_present
    CHECK (btrim(author_label) <> ''),

  -- A message says something or carries something. An empty row with no
  -- attachment is a send that failed halfway and looks to a reader like the
  -- other person said nothing on purpose.
  --
  -- The typeof guard is inside this check as well as being a check of its own,
  -- because Postgres makes no promise about the order it evaluates two checks
  -- in: jsonb_array_length on an object RAISES rather than returning false, so
  -- without it an empty body plus `{"a":1}` would fail with "cannot get array
  -- length of a non-array" instead of naming a constraint.
  CONSTRAINT chat_message_says_something
    CHECK (btrim(body) <> ''
       OR (jsonb_typeof(attachments) = 'array' AND jsonb_array_length(attachments) > 0)),
  CONSTRAINT chat_message_attachments_shape
    CHECK (jsonb_typeof(attachments) = 'array'),

  -- A reply to itself is a thread with no beginning, and the feed renderer
  -- walks it forever.
  CONSTRAINT chat_message_reply_not_self
    CHECK (reply_to_message_id IS DISTINCT FROM id),

  /*
   * A device whose clock has run away is a bug worth seeing rather than a row
   * worth keeping - attendance_mark's reasoning and roughly its window. Wide
   * backwards, because a handset that sat in a drawer over the holidays syncs
   * months late; narrow forwards, because a message cannot have been written
   * after it arrived except by a clock that is wrong.
   */
  CONSTRAINT chat_message_client_ts_plausible
    CHECK (client_ts > received_at - interval '365 days'
       AND client_ts < received_at + interval '1 day'),

  -- Holding a message in the past is not holding it.
  CONSTRAINT chat_message_hold_is_in_the_future
    CHECK (deliver_after IS NULL OR deliver_after >= received_at),

  /*
   * A withdrawal states its reason, or it is not a withdrawal.
   *
   * Both directions: a deleted_at with no reason is the row a safeguarding
   * review cannot use, and a reason with no deleted_at is a note on a message
   * that is still visible.
   */
  CONSTRAINT chat_message_withdrawal_is_explained
    CHECK ((deleted_at IS NULL) = (deleted_reason IS NULL)
       AND (deleted_reason IS NULL OR btrim(deleted_reason) <> '')),
  -- And it names who did it, unless the account has since been removed - which
  -- is the one case the foreign key above nulls this column.
  CONSTRAINT chat_message_withdrawal_is_attributed
    CHECK (deleted_at IS NOT NULL OR deleted_by_user_id IS NULL)
);

COMMENT ON TABLE chat_message IS
  'Every message ever sent. Never deleted and never edited; a withdrawal is a tombstone beside an intact body.';
COMMENT ON COLUMN chat_message.idempotency_key IS
  'The natural key of a send. UNIQUE per (tenant, author), so a replayed message is one row.';
COMMENT ON COLUMN chat_message.client_ts IS
  'The device clock. Untrusted, never ordered by, kept for disputes.';
COMMENT ON COLUMN chat_message.received_at IS
  'Ours, and the sort key of the feed - because an id minted on a phone with a wrong clock sorts wrongly.';
COMMENT ON COLUMN chat_message.deleted_at IS
  'Withdrawn, not removed. The body is still here and still readable to a role that holds the grant for it.';

/*
 * The read watermark's reference, added here because chat_channel_member is
 * declared before chat_message and a forward reference is not a thing SQL
 * does. RESTRICT for the same reason as everything else in this file: the
 * message a person had read up to is part of what they saw.
 */
ALTER TABLE chat_channel_member
  ADD CONSTRAINT chat_channel_member_last_read_same_tenant
    FOREIGN KEY (tenant_id, last_read_message_id) REFERENCES chat_message (tenant_id, id)
    ON DELETE RESTRICT;

-- The feed: one channel, newest first. received_at leads the id because the id
-- may have been minted on a phone and cannot be trusted to sort; the id is
-- there to break ties within a millisecond deterministically, so pagination
-- does not skip or repeat a message.
CREATE INDEX chat_message_feed_idx
  ON chat_message (tenant_id, channel_id, received_at DESC, id DESC);

-- "Everything this person has written" - the safeguarding query, and the one a
-- school runs when a teacher or a parent is the subject of a complaint rather
-- than a channel.
CREATE INDEX chat_message_author_idx
  ON chat_message (tenant_id, author_user_id, received_at DESC);

-- The quiet-hours release sweep. Partial, so it stays the size of what is
-- actually held rather than the size of the table.
CREATE INDEX chat_message_held_idx
  ON chat_message (tenant_id, deliver_after)
  WHERE deliver_after IS NOT NULL;

-- The moderation review list: what has been withdrawn in this channel. Small
-- by construction, which is why it is worth a partial index of its own.
CREATE INDEX chat_message_withdrawn_idx
  ON chat_message (tenant_id, channel_id, deleted_at DESC)
  WHERE deleted_at IS NOT NULL;

-- ----------------------------------------------- who may put a message here

/*
 * A message's author is in the channel, is allowed to write in it, and the
 * channel is one that has an adult answerable for it.
 *
 * This is the rule that makes member_role = 'observer' mean something. "Your
 * parent can read them" puts a guardian in their child's one-to-one thread
 * with a teacher; if that seat could also post, the thread would stop being a
 * record of what the teacher and the child said and nobody reading it later
 * could tell which it was.
 *
 * Three deliberate softenings, all of them because the client is a phone that
 * was offline:
 *
 *   A past membership counts. A message queued on Friday and synced on Monday,
 *   after the sender's last day, was still really sent on Friday - and
 *   refusing it loses it. Whether somebody should still be able to authenticate
 *   and sync is the gateway's question; left_at beside received_at is how an
 *   audit sees it afterwards.
 *
 *   An archived channel still accepts a late sync, for the same reason. A term
 *   that ended on the 31st must not silently eat the messages sent on the 30th.
 *
 *   A channel waiting for a moderator accepts nothing. This is the one that
 *   stays hard: the prototype's student-requested group sits in "Needs a
 *   teacher" precisely because nobody has accepted responsibility for it, and
 *   a channel in that state carrying messages is the failure the state exists
 *   to prevent.
 */
CREATE FUNCTION chat_message_author_may_post() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_status text;
  v_role   text;
BEGIN
  SELECT c.status INTO v_status
    FROM chat_channel c
   WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.channel_id;

  -- The foreign key has already established the channel exists; this is only
  -- reachable when row level security has hidden it, which means the caller is
  -- writing into another tenant and is about to be refused anyway.
  IF NOT FOUND THEN
    RAISE EXCEPTION 'chat channel % is not visible to this tenant', NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_channel_is_visible';
  END IF;

  IF v_status = 'pending_moderator' THEN
    RAISE EXCEPTION
      'chat channel % has no moderator yet and cannot carry messages', NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_channel_is_moderated',
            HINT = 'Name a staff moderator and set the channel status to open first.';
  END IF;

  SELECT m.member_role INTO v_role
    FROM chat_channel_member m
   WHERE m.tenant_id = NEW.tenant_id
     AND m.channel_id = NEW.channel_id
     AND m.user_id = NEW.author_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'user % has never been a member of chat channel %',
      NEW.author_user_id, NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_author_is_a_member';
  END IF;

  IF v_role = 'observer' THEN
    RAISE EXCEPTION
      'user % observes chat channel % and may not post in it',
      NEW.author_user_id, NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_observer_may_not_post',
            HINT = 'A guardian reads their child''s thread with a teacher. Posting would make every 1:1 a three-way conversation.';
  END IF;

  RETURN NEW;
END;
$$;

/*
 * BEFORE INSERT only.
 *
 * Not on UPDATE, because the only updates this table permits are the
 * withdrawal columns - and a moderator withdrawing a message is by definition
 * not the author posting one. chat_message_is_final() below is what polices
 * updates.
 */
CREATE TRIGGER chat_message_author_may_post
  BEFORE INSERT ON chat_message
  FOR EACH ROW EXECUTE FUNCTION chat_message_author_may_post();

-- ------------------------------------------------- a child is never alone

/*
 * A channel with a parent or a child in it has somebody from the school in it.
 *
 * The second half of the safeguarding rule, and a trigger rather than an index
 * because it is a MINIMUM across rows: "at least one staff seat" is not
 * something a unique index can say. Deferred to commit, for the reason 0012
 * gives about double-entry - a channel is populated one member at a time, and
 * after the first insert it is by definition incomplete. Checking per statement
 * would make a channel impossible to create in the order anybody creates one;
 * checking at commit makes a channel without an adult impossible to have.
 *
 * It fires on leaving as well as joining, which is the case worth having it
 * for: the group whose only teacher resigns does not quietly become a room of
 * children. The transaction that sets their left_at is refused, and the school
 * has to name a replacement in the same breath.
 *
 * A staff-only channel is fine and never touches this. So is an empty one - a
 * section channel created with the section, before anybody is enrolled.
 */
CREATE FUNCTION chat_channel_needs_an_adult() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_channel  uuid := coalesce(NEW.channel_id, OLD.channel_id);
  v_tenant   uuid := coalesce(NEW.tenant_id, OLD.tenant_id);
  v_staff    int;
  v_children int;
BEGIN
  SELECT count(*) FILTER (WHERE m.party_kind = 'staff'),
         count(*) FILTER (WHERE m.party_kind <> 'staff')
    INTO v_staff, v_children
    FROM chat_channel_member m
   WHERE m.tenant_id = v_tenant
     AND m.channel_id = v_channel
     AND m.left_at IS NULL;

  IF v_children > 0 AND v_staff = 0 THEN
    RAISE EXCEPTION
      'chat channel % has % member(s) who are parents or pupils and nobody from the school',
      v_channel, v_children
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_channel_needs_an_adult',
            HINT = 'Add a staff member in the same transaction. A child is never in a channel without one.';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER chat_channel_needs_an_adult
  AFTER INSERT OR UPDATE OR DELETE ON chat_channel_member
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION chat_channel_needs_an_adult();

-- ------------------------------------------------------------ once it is sent

/*
 * A message is what it said.
 *
 * Its body, its author, its channel and its timestamps are the record. There
 * is no edit: a correction is a second message, which leaves both what was
 * said and what was meant - editing the first leaves neither, and a thread
 * whose history can be rewritten is worth nothing to the complaint it will be
 * read for. The same argument 0012 makes about a posted journal entry.
 *
 * What an update may do: withdraw the message, release a message held for
 * quiet hours, and nothing else.
 *
 * The withdrawal is one-way. Un-withdrawing would mean the answer to "was this
 * message taken back" depended on when you asked, and with no per-message
 * history table there would be nothing to tell you it had ever been flipped.
 * A moderator who withdrew the wrong message still has the body, intact, and
 * can say so - which is a better position than a flag that can be cleared.
 */
CREATE FUNCTION chat_message_is_final() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.channel_id IS DISTINCT FROM OLD.channel_id
     OR NEW.author_user_id IS DISTINCT FROM OLD.author_user_id
     OR NEW.author_label IS DISTINCT FROM OLD.author_label
     OR NEW.body IS DISTINCT FROM OLD.body
     OR NEW.attachments IS DISTINCT FROM OLD.attachments
     OR NEW.reply_to_message_id IS DISTINCT FROM OLD.reply_to_message_id
     OR NEW.client_ts IS DISTINCT FROM OLD.client_ts
     OR NEW.received_at IS DISTINCT FROM OLD.received_at
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key THEN
    RAISE EXCEPTION 'chat message % cannot be edited', OLD.id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_is_final',
            HINT = 'Send a correction. A thread whose history can be rewritten is not a record.';
  END IF;

  IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
    RAISE EXCEPTION 'chat message % has been withdrawn and cannot be reinstated', OLD.id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_withdrawal_is_one_way',
            HINT = 'The body is intact and readable to a role holding the grant for it.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER chat_message_is_final
  BEFORE UPDATE ON chat_message
  FOR EACH ROW EXECUTE FUNCTION chat_message_is_final();

-- -------------------------------------------------------------------- RLS

/*
 * FORCE as well as ENABLE, which rls.test.mjs asserts for every table in the
 * schema. ENABLE exempts the table owner and FORCE does not; it changes
 * nothing while the owner is a superuser, and it is what makes the schema
 * correct the day the owner is an ordinary role.
 */
ALTER TABLE chat_channel        ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_channel        FORCE  ROW LEVEL SECURITY;
ALTER TABLE chat_channel_member ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_channel_member FORCE  ROW LEVEL SECURITY;
ALTER TABLE chat_message        ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_message        FORCE  ROW LEVEL SECURITY;

CREATE POLICY chat_channel_isolation ON chat_channel
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY chat_channel_member_isolation ON chat_channel_member
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY chat_message_isolation ON chat_message
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

/*
 * No DELETE anywhere in this file, and that is the retention rule rather than
 * a decoration on it.
 *
 *   chat_message        a message is withdrawn, never removed.
 *   chat_channel_member a seat is vacated by left_at, never removed - who
 *                       could read a message is part of the record.
 *   chat_channel        a channel is archived, never removed, and the RESTRICT
 *                       on chat_message would refuse it even if DELETE were
 *                       granted.
 *
 * UPDATE is granted on all three, and on chat_message it reaches only the
 * withdrawal and quiet-hours columns because chat_message_is_final() refuses
 * the rest. That is deliberate: a privilege that can be widened by a later
 * migration is a worse guard than a trigger somebody has to explain away.
 */
GRANT SELECT, INSERT, UPDATE ON chat_channel, chat_channel_member, chat_message
  TO ai_school_app;
