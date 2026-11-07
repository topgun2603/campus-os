-- Chat conveniences: reactions, a short edit window, pinned messages, and
-- per-member mute, pin and archive of a conversation. S3-API-27.
--
-- The things a WhatsApp-like client does that 0035 had no row for. Each one is
-- small, and each one touches a rule chat was built around, so each one is
-- written down here with the rule it keeps.
--
-- **A reaction is a small act of writing.** One emoji from a fixed set, one per
-- person per message, on a message the person reads. It is held to the rules a
-- message is held to - a live seat that is not an observer, a seat that still
-- proves what it says (0044), a child still on the course (0052), a channel
-- that is open - because a parent's heart on another child's message in a
-- course discussion is an adult the school does not employ talking to children
-- who are not theirs, in emoji. A reaction is never deleted: taking one back
-- sets removed_at, and changing one is an update the API records.
--
-- **An edit never overwrites.** 0035: "the body is never overwritten and never
-- removed", and a thread whose history can be rewritten is worth nothing to the
-- complaint it will be read for. That stays true. The original body stays in
-- chat_message.body, untouched; every edit is a row of its own in
-- chat_message_edit, insert only; and the text a thread shows is the latest
-- edit, copied onto the message by trigger from that row and from nowhere else.
-- Only the author edits, only within fifteen minutes of the server taking the
-- message, only while the message stands (not withdrawn) and only while the
-- author could still post it.
--
-- **A pin is the moderator's.** A message pinned to the top of a conversation
-- is the school saying "this matters", so the person pinning is on the staff
-- register and moderates the channel. A withdrawn message is unpinned by the
-- same write that withdraws it - a tombstone at the top of a thread is a
-- notice that says nothing.
--
-- **Mute, pin and archive of a conversation are one person's view of their
-- own list.** They change nothing anybody else sees, so they are columns on
-- that person's seat, and they change nothing about what the seat reads.
--
-- Search needs nothing here: it is a read, filtered through chat_seat_reads
-- (0056) like the feed, in the API.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds chat_message_reaction and chat_message_edit, empty, with row level
--     security forced.
--   * Adds nullable columns to chat_message (edited_body, edited_at, pinned_at,
--     pinned_by_user_id) and chat_channel_member (muted_until, list_pinned_at,
--     list_archived_at). No existing row changes.
--   * Adds triggers that refuse writes to the new columns and tables the rules
--     forbid. None touches a write that was allowed before.

-- ------------------------------------------------------- may this person write

/*
 * Why this person may not write in this conversation now, or NULL when they
 * may. The rules a send meets (0035, 0044, 0052), asked as one question, for
 * the acts that are writing without being a message: reacting and editing.
 *
 * Stricter than a send in one place, deliberately: a send from a seat that has
 * ended may still land (0035, for the phone that queued it offline), and a
 * reaction or an edit from one may not. Neither is ever queued for days - and
 * an ended seat reaching back into a conversation it left, to react or to
 * rewrite, is exactly the reach 0056 took away.
 */
CREATE FUNCTION chat_writer_problem(p_tenant uuid, p_channel uuid, p_user uuid) RETURNS text
  LANGUAGE sql STABLE
AS $$
  SELECT CASE
    WHEN s.user_id IS NULL OR s.left_at IS NOT NULL THEN 'chat_writer_has_a_live_seat'
    WHEN s.member_role = 'observer' THEN 'chat_writer_is_not_an_observer'
    WHEN c.status <> 'open' THEN 'chat_writer_channel_is_open'
    WHEN chat_seat_problem(s.tenant_id, s.user_id, s.party_kind, s.on_behalf_of_student_id)
           IS NOT NULL THEN 'chat_writer_seat_holds'
    WHEN c.course_id IS NOT NULL AND s.party_kind <> 'staff'
         AND NOT chat_course_learner(c.tenant_id, c.course_id, s.on_behalf_of_student_id)
      THEN 'chat_writer_seat_holds'
  END
    FROM chat_channel c
    LEFT JOIN chat_channel_member s
      ON s.tenant_id = c.tenant_id AND s.channel_id = c.id AND s.user_id = p_user
   WHERE c.tenant_id = p_tenant AND c.id = p_channel
$$;

-- ------------------------------------------------------------------ reactions

/*
 * The six WhatsApp offers by default, by name rather than by code point: a
 * name survives every encoding between a database and a budget Android phone,
 * and the handset draws the emoji. Six because a small set is the point - a
 * reaction is a nod, not a vocabulary, and every symbol added is one more a
 * moderator has to read meaning into.
 */
CREATE TABLE chat_message_reaction (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  message_id  uuid NOT NULL,
  user_id     uuid NOT NULL,
  emoji       text NOT NULL,
  reacted_at  timestamptz NOT NULL DEFAULT now(),
  -- Taken back, or NULL while it stands. Never deleted: who reacted how to a
  -- message is part of the conversation a school may have to read.
  removed_at  timestamptz,

  CONSTRAINT chat_message_reaction_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT chat_message_reaction_message_same_tenant
    FOREIGN KEY (tenant_id, message_id) REFERENCES chat_message (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chat_message_reaction_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT chat_message_reaction_tenant_scoped_key UNIQUE (tenant_id, id),
  -- One per person per message. Changing it is an update, not a second row.
  CONSTRAINT chat_message_reaction_one_each UNIQUE (tenant_id, message_id, user_id),

  CONSTRAINT chat_message_reaction_emoji_known
    CHECK (emoji IN ('thumbs_up', 'heart', 'laugh', 'wow', 'sad', 'thanks')),
  CONSTRAINT chat_message_reaction_removed_after
    CHECK (removed_at IS NULL OR removed_at >= reacted_at)
);

COMMENT ON TABLE chat_message_reaction IS
  'One emoji from a fixed six, per person per message. Never deleted; removed_at takes one back.';

CREATE INDEX chat_message_reaction_message_idx
  ON chat_message_reaction (tenant_id, message_id) WHERE removed_at IS NULL;

/*
 * A reaction is put on, or changed, only by somebody who could write here now,
 * on a message they read that is standing and delivered. Taking one back is
 * never refused: undoing a nod cannot make a room less safe.
 *
 * reacted_at moves with every put-on or change, so "when" is the latest act.
 */
CREATE FUNCTION chat_reaction_is_allowed() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_msg      chat_message%ROWTYPE;
  v_problem  text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.removed_at IS NOT NULL AND OLD.removed_at IS NULL
     AND NEW.emoji = OLD.emoji THEN
    RETURN NEW;
  END IF;
  IF NEW.removed_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_msg FROM chat_message m
   WHERE m.tenant_id = NEW.tenant_id AND m.id = NEW.message_id;
  -- Another school's message: the composite foreign key names it.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  v_problem := chat_writer_problem(NEW.tenant_id, v_msg.channel_id, NEW.user_id);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION 'user % cannot react in chat channel %: %', NEW.user_id, v_msg.channel_id, v_problem
      USING ERRCODE = 'check_violation',
            CONSTRAINT = v_problem,
            HINT = 'A reaction is held to the rules a message is: a live seat that writes, in an open conversation.';
  END IF;

  IF v_msg.deleted_at IS NOT NULL
     OR (v_msg.deliver_after IS NOT NULL AND v_msg.deliver_after > now()
         AND v_msg.author_user_id <> NEW.user_id)
     OR NOT chat_seat_reads(v_msg.tenant_id, v_msg.channel_id, NEW.user_id,
                            v_msg.author_user_id, v_msg.received_at, v_msg.deliver_after) THEN
    RAISE EXCEPTION 'user % cannot react to message %: it is withdrawn, held, or not theirs to read',
      NEW.user_id, NEW.message_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_reaction_message_is_readable';
  END IF;

  NEW.reacted_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER chat_reaction_is_allowed
  BEFORE INSERT OR UPDATE ON chat_message_reaction
  FOR EACH ROW EXECUTE FUNCTION chat_reaction_is_allowed();

ALTER TABLE chat_message_reaction ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_message_reaction FORCE  ROW LEVEL SECURITY;
CREATE POLICY chat_message_reaction_isolation ON chat_message_reaction
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- No DELETE, as everywhere in chat.
GRANT SELECT, INSERT, UPDATE ON chat_message_reaction TO campus_os_app;

-- ---------------------------------------------------------------------- edits

/* Fifteen minutes, WhatsApp's own: long enough to fix a typo, short enough that nobody has replied to the original and moved on. */
CREATE FUNCTION chat_edit_window() RETURNS interval
  LANGUAGE sql IMMUTABLE
AS $$ SELECT interval '15 minutes' $$;

ALTER TABLE chat_message
  ADD COLUMN edited_body       text,
  ADD COLUMN edited_at         timestamptz,
  ADD COLUMN pinned_at         timestamptz,
  ADD COLUMN pinned_by_user_id uuid;

ALTER TABLE chat_message
  ADD CONSTRAINT chat_message_edit_is_whole
    CHECK ((edited_body IS NULL) = (edited_at IS NULL)),
  ADD CONSTRAINT chat_message_pin_is_attributed
    CHECK ((pinned_at IS NULL) = (pinned_by_user_id IS NULL)),
  -- RESTRICT: the person who pinned a notice is part of the notice.
  ADD CONSTRAINT chat_message_pinner_same_tenant
    FOREIGN KEY (tenant_id, pinned_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE RESTRICT;

COMMENT ON COLUMN chat_message.edited_body IS
  'The text a thread shows after an edit, copied from the latest chat_message_edit by trigger. body stays the original.';
COMMENT ON COLUMN chat_message.pinned_at IS
  'Pinned to the top of its conversation by a moderator, or NULL.';

/*
 * Every version an author wrote after the first, insert only. The first is
 * chat_message.body, which nothing changes.
 */
CREATE TABLE chat_message_edit (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  message_id      uuid NOT NULL,
  editor_user_id  uuid NOT NULL,
  body            text NOT NULL,
  edited_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chat_message_edit_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT chat_message_edit_message_same_tenant
    FOREIGN KEY (tenant_id, message_id) REFERENCES chat_message (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chat_message_edit_editor_same_tenant
    FOREIGN KEY (tenant_id, editor_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chat_message_edit_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT chat_message_edit_says_something
    CHECK (btrim(body) <> '' AND char_length(body) <= 4000)
);

COMMENT ON TABLE chat_message_edit IS
  'Each later version of a message, insert only. The original is chat_message.body, unchanged.';

CREATE INDEX chat_message_edit_message_idx ON chat_message_edit (tenant_id, message_id, edited_at);

/*
 * Only the author, within the window, of a message that stands, while they
 * could still write here - and saying something new.
 *
 * The window is from received_at, the server's clock: a device's clock is a
 * claim (0035), and a claim cannot widen what somebody may rewrite.
 */
CREATE FUNCTION chat_edit_is_allowed() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_msg     chat_message%ROWTYPE;
  v_problem text;
BEGIN
  SELECT * INTO v_msg FROM chat_message m
   WHERE m.tenant_id = NEW.tenant_id AND m.id = NEW.message_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_msg.author_user_id <> NEW.editor_user_id THEN
    RAISE EXCEPTION 'user % did not write message % and cannot edit it', NEW.editor_user_id, NEW.message_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'chat_edit_by_the_author';
  END IF;

  IF v_msg.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'message % has been withdrawn and cannot be edited', NEW.message_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'chat_edit_message_stands';
  END IF;

  NEW.edited_at := now();
  IF NEW.edited_at > v_msg.received_at + chat_edit_window() THEN
    RAISE EXCEPTION 'message % is older than the edit window', NEW.message_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'chat_edit_within_the_window',
            HINT = 'Send a correction. After fifteen minutes, a message is what it said.';
  END IF;

  v_problem := chat_writer_problem(NEW.tenant_id, v_msg.channel_id, NEW.editor_user_id);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION 'user % cannot edit in chat channel %: %', NEW.editor_user_id, v_msg.channel_id, v_problem
      USING ERRCODE = 'check_violation', CONSTRAINT = v_problem;
  END IF;

  IF NEW.body = coalesce(v_msg.edited_body, v_msg.body) THEN
    RAISE EXCEPTION 'that edit says what message % already says', NEW.message_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'chat_edit_changes_something';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER chat_edit_is_allowed
  BEFORE INSERT ON chat_message_edit
  FOR EACH ROW EXECUTE FUNCTION chat_edit_is_allowed();

/* The text a thread shows, from the edit just recorded and from nowhere else. */
CREATE FUNCTION chat_edit_shows() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE chat_message
     SET edited_body = NEW.body, edited_at = NEW.edited_at
   WHERE tenant_id = NEW.tenant_id AND id = NEW.message_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_edit_shows
  AFTER INSERT ON chat_message_edit
  FOR EACH ROW EXECUTE FUNCTION chat_edit_shows();

/*
 * The text this reader is shown, and when it was last edited as far as they
 * know.
 *
 * 0056's rule reaches edits: a seat that ended reads what came before it
 * ended, and an edit made after is something the room did after they left. So
 * a reader is shown the latest version made within what their seat reads -
 * the original when none was. Their own message and the channel's moderator
 * see the latest; `p_whole` is the API's answer for a reviewer reading the
 * whole thread under a grant this database does not evaluate (0056).
 *
 * Never decides the withdrawn mask: that is the API's, from role_permission.
 */
CREATE FUNCTION chat_message_shown(
  p_tenant uuid, p_message uuid, p_reader uuid, p_whole boolean,
  OUT body text, OUT edited_at timestamptz
)
  LANGUAGE sql STABLE
AS $$
  SELECT v.body, v.edited_at
    FROM chat_message m
    CROSS JOIN LATERAL (
      -- The latest, when this reader reads it.
      SELECT 1 AS rank, m.edited_body AS body, m.edited_at
       WHERE m.edited_at IS NOT NULL
         AND (p_whole OR chat_seat_reads(m.tenant_id, m.channel_id, p_reader,
                                         m.author_user_id, m.edited_at, NULL))
      UNION ALL
      -- Else the latest they read.
      (SELECT 2, e.body, e.edited_at
         FROM chat_message_edit e
        WHERE m.edited_at IS NOT NULL
          AND e.tenant_id = m.tenant_id AND e.message_id = m.id
          AND chat_seat_reads(m.tenant_id, m.channel_id, p_reader,
                              m.author_user_id, e.edited_at, NULL)
        ORDER BY e.edited_at DESC
        LIMIT 1)
      UNION ALL
      -- Else what was sent.
      SELECT 3, m.body, NULL::timestamptz
    ) v
   WHERE m.tenant_id = p_tenant AND m.id = p_message
   ORDER BY v.rank
   LIMIT 1
$$;

/*
 * The shown text changes only to the latest recorded edit, and a pin only as a
 * moderator may set it.
 *
 * Without the first half, edited_body would be a column any UPDATE could
 * rewrite - an edit with no history, which is the overwrite 0035 forbids by
 * another name. Without the second, a pin is whoever last wrote the column.
 *
 * And a withdrawal unpins, in the same write.
 */
CREATE FUNCTION chat_message_pins_and_edits_hold() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.edited_body IS DISTINCT FROM OLD.edited_body
     OR NEW.edited_at IS DISTINCT FROM OLD.edited_at THEN
    IF NOT EXISTS (
         SELECT 1 FROM chat_message_edit e
          WHERE e.tenant_id = NEW.tenant_id AND e.message_id = NEW.id
            AND e.body = NEW.edited_body AND e.edited_at = NEW.edited_at
            AND NOT EXISTS (SELECT 1 FROM chat_message_edit later
                             WHERE later.tenant_id = e.tenant_id
                               AND later.message_id = e.message_id
                               AND later.edited_at > e.edited_at)) THEN
      RAISE EXCEPTION 'message % shows only the latest recorded edit', NEW.id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'chat_message_edit_is_recorded',
              HINT = 'Insert into chat_message_edit. The text shown follows from it.';
    END IF;
  END IF;

  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    NEW.pinned_at := NULL;
    NEW.pinned_by_user_id := NULL;
  ELSIF NEW.pinned_at IS NOT NULL
        AND (OLD.pinned_at IS NULL OR NEW.pinned_by_user_id IS DISTINCT FROM OLD.pinned_by_user_id) THEN
    IF NEW.deleted_at IS NOT NULL
       OR (NEW.deliver_after IS NOT NULL AND NEW.deliver_after > now()) THEN
      RAISE EXCEPTION 'message % is withdrawn or still held and cannot be pinned', NEW.id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'chat_pin_message_stands';
    END IF;
    IF NOT chat_is_staff(NEW.tenant_id, NEW.pinned_by_user_id)
       OR NOT EXISTS (
         SELECT 1 FROM chat_channel c
          WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.channel_id
            AND (c.moderator_user_id = NEW.pinned_by_user_id
                 OR EXISTS (SELECT 1 FROM chat_channel_member s
                             WHERE s.tenant_id = c.tenant_id AND s.channel_id = c.id
                               AND s.user_id = NEW.pinned_by_user_id
                               AND s.member_role = 'moderator' AND s.left_at IS NULL))) THEN
      RAISE EXCEPTION 'user % does not moderate the conversation message % is in', NEW.pinned_by_user_id, NEW.id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'chat_pin_by_a_moderator';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

/*
 * Named to fire after chat_message_is_final (BEFORE triggers run in name
 * order), which still refuses any change to the original body.
 */
CREATE TRIGGER chat_message_pins_and_edits_hold
  BEFORE UPDATE ON chat_message
  FOR EACH ROW EXECUTE FUNCTION chat_message_pins_and_edits_hold();

CREATE INDEX chat_message_pinned_idx
  ON chat_message (tenant_id, channel_id, pinned_at DESC) WHERE pinned_at IS NOT NULL;

ALTER TABLE chat_message_edit ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_message_edit FORCE  ROW LEVEL SECURITY;
CREATE POLICY chat_message_edit_isolation ON chat_message_edit
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- Insert only: an edit is never itself edited or removed.
GRANT SELECT, INSERT ON chat_message_edit TO campus_os_app;

-- ------------------------------------------------------- one person's own list

ALTER TABLE chat_channel_member
  ADD COLUMN muted_until      timestamptz,
  ADD COLUMN list_pinned_at   timestamptz,
  ADD COLUMN list_archived_at timestamptz;

COMMENT ON COLUMN chat_channel_member.muted_until IS
  'No notifications for this person from this conversation until then (''infinity'' for always). Changes nothing they read.';
COMMENT ON COLUMN chat_channel_member.list_pinned_at IS
  'Pinned to the top of this person''s own chat list, or NULL.';
COMMENT ON COLUMN chat_channel_member.list_archived_at IS
  'Moved out of this person''s main chat list into their archive, or NULL. Not the channel''s own archive.';

-- ---------------------------------------------------------------- grants

GRANT EXECUTE ON FUNCTION chat_writer_problem(uuid, uuid, uuid) TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_edit_window() TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_message_shown(uuid, uuid, uuid, boolean) TO campus_os_app;
