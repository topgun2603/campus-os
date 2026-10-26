-- Chat media: photos, documents and voice notes. S3-API-26.
--
-- 0035 gave chat_message an `attachments` column - "references to objects in
-- the file store, never the files" - and nothing ever uploaded into it, nor
-- checked what it referred to. A client could write any JSON there: a key into
-- another channel's files, a URL to anywhere. This file makes an attachment a
-- row, and the message's column a copy of rows the database vouches for.
--
-- Five decisions.
--
-- **A file is a row before it is a reference.** chat_attachment records one
-- uploaded file: which channel it was sent towards, who sent it, what kind it
-- is, how big, and the store key - always under the school's own prefix. The
-- API writes the row and the bytes in one transaction, so a row exists only
-- for a file that fully arrived; nothing can be attached that is not one.
--
-- **Attaching is the database's job, at the moment the message is written.**
-- A message's `attachments` names uploads by id. A trigger replaces each
-- element with the upload's own facts - kind, type, size, name, duration - so
-- what a reader sees came from the row, not from the client; refuses an id
-- that is not an upload by this author into this channel, or that is already
-- attached to another message; and enforces the per-message limits. Then the
-- upload is marked as belonging to the message, for good: 0035's
-- chat_message_is_final already refuses any later change to `attachments`.
--
-- **Only somebody who may post here may upload here.** A live seat that is not
-- an observer's, on a channel somebody is accountable for, whose seat still
-- proves itself (0044's chat_seat_problem). An observing guardian cannot send a
-- photo any more than a sentence.
--
-- **Who may read a file is who may read its message.** Not a new rule: 0056's
-- chat_message_readable_by, asked by the API before a single byte is streamed.
-- An ended seat reads the files of what it read; another school's file is not
-- in the table. An upload not yet attached is its uploader's alone.
--
-- **Never deleted.** Full retention (0035) covers what was sent, files
-- included: there is no DELETE grant, and the row outlives a withdrawal. The
-- withdrawal hides the file exactly as it hides the body - the API serves a
-- withdrawn message's files only to a role that may read a withdrawn body.
--
-- THE LIMITS, per file and per message. Checks here, so a second writer cannot
-- store what the endpoint would not accept:
--
--   image      image/jpeg, image/png, image/webp; up to 10 MB as uploaded, and
--              re-encoded by the API with its metadata - EXIF location
--              included - stripped before the bytes are stored
--   document   PDF and Office (doc, docx, xls, xlsx, ppt, pptx); up to 20 MB
--   voice      audio/mp4 (m4a/AAC), audio/aac, audio/mpeg, audio/ogg,
--              audio/webm; up to 10 MB and five minutes, with its duration
--   a message  at most 10 files, at most one of them a voice note
--
-- No SVG, no HTML, nothing executable: a file a browser can run is a stored
-- script with a child's chat around it.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds a table and triggers. Existing
-- messages are not checked; a new message whose attachments are not uploads is
-- refused, which nothing in the product writes today.

-- ----------------------------------------------------------------- the files

CREATE TABLE chat_attachment (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  channel_id    uuid NOT NULL,
  uploader_user_id uuid NOT NULL,

  -- 'image' | 'document' | 'voice'. The kind decides the limits and how a
  -- client draws it.
  kind          text NOT NULL,
  content_type  text NOT NULL,
  byte_size     bigint NOT NULL,

  -- The name it had on the phone, cleaned by the API, for a document's bubble
  -- and its download. Never part of the key.
  file_name     text NOT NULL,

  -- Where the bytes are. `<tenant>/chat/<channel>/<random>` - see objectKey()
  -- in the API - and checked here to start with the school.
  object_key    text NOT NULL,

  -- A voice note's length, as the recorder measured it. A claim, bounded.
  duration_ms   int,
  -- A photograph's size after the API re-encoded it.
  width         int,
  height        int,

  -- The message it went out in. NULL until then; set once, by the trigger
  -- below, and never moved.
  message_id    uuid,
  attached_at   timestamptz,

  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chat_attachment_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT chat_attachment_channel_same_tenant
    FOREIGN KEY (tenant_id, channel_id) REFERENCES chat_channel (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chat_attachment_uploader_same_tenant
    FOREIGN KEY (tenant_id, uploader_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chat_attachment_message_same_tenant
    FOREIGN KEY (tenant_id, message_id) REFERENCES chat_message (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT chat_attachment_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT chat_attachment_key_unique UNIQUE (object_key),

  CONSTRAINT chat_attachment_kind_known CHECK (kind IN ('image', 'document', 'voice')),

  CONSTRAINT chat_attachment_type_allowed CHECK (
    (kind = 'image' AND content_type IN ('image/jpeg', 'image/png', 'image/webp'))
    OR (kind = 'document' AND content_type IN (
          'application/pdf',
          'application/msword',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.ms-excel',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-powerpoint',
          'application/vnd.openxmlformats-officedocument.presentationml.presentation'))
    OR (kind = 'voice' AND content_type IN (
          'audio/mp4', 'audio/aac', 'audio/mpeg', 'audio/ogg', 'audio/webm'))),

  CONSTRAINT chat_attachment_size_allowed CHECK (
    byte_size > 0
    AND byte_size <= CASE kind WHEN 'image' THEN 10485760
                               WHEN 'document' THEN 20971520
                               ELSE 10485760 END),

  -- A voice note says how long it is, and nothing else does.
  CONSTRAINT chat_attachment_voice_has_duration CHECK (
    (kind = 'voice') = (duration_ms IS NOT NULL)
    AND (duration_ms IS NULL OR duration_ms BETWEEN 1 AND 300000)),

  CONSTRAINT chat_attachment_image_has_size CHECK (
    (kind = 'image') = (width IS NOT NULL AND height IS NOT NULL)
    AND (width IS NULL OR (width > 0 AND height > 0))),

  CONSTRAINT chat_attachment_name_present CHECK (
    btrim(file_name) <> '' AND char_length(file_name) <= 200),

  -- The school's own prefix, so a key that reached a log cannot be bent into
  -- another school's file - the same rule the store's drivers keep.
  CONSTRAINT chat_attachment_key_is_the_schools CHECK (
    object_key LIKE tenant_id::text || '/chat/%'),

  CONSTRAINT chat_attachment_attached_together CHECK (
    (message_id IS NULL) = (attached_at IS NULL))
);

COMMENT ON TABLE chat_attachment IS
  'A file uploaded into a chat channel. Attached to one message, once, by trigger; never deleted.';

CREATE INDEX chat_attachment_message_idx
  ON chat_attachment (tenant_id, message_id) WHERE message_id IS NOT NULL;
CREATE INDEX chat_attachment_uploader_idx
  ON chat_attachment (tenant_id, uploader_user_id, created_at DESC);
CREATE INDEX chat_attachment_channel_idx ON chat_attachment (tenant_id, channel_id);

-- ------------------------------------------------------- who may upload here

/*
 * The uploader may post here: a live seat, not an observer's, that still proves
 * itself, on a channel that has somebody accountable for it.
 *
 * The same three things 0035 and 0044 ask of a message, asked earlier - so a
 * file that could never be sent is never stored.
 */
CREATE FUNCTION chat_attachment_uploader_may_post() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_status  text;
  v_role    text;
  v_party   text;
  v_student uuid;
  v_left    timestamptz;
  v_problem text;
BEGIN
  SELECT c.status INTO v_status
    FROM chat_channel c
   WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.channel_id;

  IF v_status = 'pending_moderator' THEN
    RAISE EXCEPTION 'chat channel % has no moderator yet and carries nothing', NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_channel_is_moderated';
  END IF;

  SELECT m.member_role, m.party_kind, m.on_behalf_of_student_id, m.left_at
    INTO v_role, v_party, v_student, v_left
    FROM chat_channel_member m
   WHERE m.tenant_id = NEW.tenant_id AND m.channel_id = NEW.channel_id
     AND m.user_id = NEW.uploader_user_id;

  IF NOT FOUND OR v_left IS NOT NULL THEN
    RAISE EXCEPTION 'user % holds no seat in chat channel % to upload into',
      NEW.uploader_user_id, NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_attachment_uploader_is_seated';
  END IF;

  IF v_role = 'observer' THEN
    RAISE EXCEPTION 'user % observes chat channel % and may not send into it',
      NEW.uploader_user_id, NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_observer_may_not_post';
  END IF;

  v_problem := chat_seat_problem(NEW.tenant_id, NEW.uploader_user_id, v_party, v_student);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION 'user %''s seat in chat channel % no longer holds: %',
      NEW.uploader_user_id, NEW.channel_id, v_problem
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_author_seat_holds';
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_attachment_uploader_may_post
  AFTER INSERT ON chat_attachment
  FOR EACH ROW EXECUTE FUNCTION chat_attachment_uploader_may_post();

/*
 * An upload is what it was. Its facts never change; the only write after it is
 * the one that attaches it, once.
 */
CREATE FUNCTION chat_attachment_is_final() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.channel_id IS DISTINCT FROM OLD.channel_id
     OR NEW.uploader_user_id IS DISTINCT FROM OLD.uploader_user_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.content_type IS DISTINCT FROM OLD.content_type
     OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
     OR NEW.file_name IS DISTINCT FROM OLD.file_name
     OR NEW.object_key IS DISTINCT FROM OLD.object_key
     OR NEW.duration_ms IS DISTINCT FROM OLD.duration_ms
     OR NEW.width IS DISTINCT FROM OLD.width
     OR NEW.height IS DISTINCT FROM OLD.height
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (OLD.message_id IS NOT NULL
         AND (NEW.message_id IS DISTINCT FROM OLD.message_id
              OR NEW.attached_at IS DISTINCT FROM OLD.attached_at)) THEN
    RAISE EXCEPTION 'chat attachment % cannot be changed', OLD.id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_attachment_is_final',
            HINT = 'An upload is attached to one message, once. Upload again to send it again.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER chat_attachment_is_final
  BEFORE UPDATE ON chat_attachment
  FOR EACH ROW EXECUTE FUNCTION chat_attachment_is_final();

-- --------------------------------------------------- attaching, on the message

/*
 * A message's attachments are uploads, made canonical.
 *
 * Every element must be an object naming an upload by `id`, and is replaced
 * with that upload's facts. Refused, by name: an element that names no upload
 * here, an upload by somebody else or into another channel, one already
 * attached to a different message, a repeated one, and more than the limits.
 *
 * BEFORE INSERT, because it rewrites the row. That means it runs for a replayed
 * send too (ON CONFLICT is decided after BEFORE triggers) - so an upload
 * already attached to the message this send is a replay of (same author, same
 * idempotency key) is accepted, and the conflict then turns the insert into
 * the no-op it always was.
 *
 * The uploads are locked, so two messages racing for one file cannot both
 * have it: the second waits, then finds it taken.
 */
CREATE FUNCTION chat_message_attachments_are_uploads() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_element jsonb;
  v_id      uuid;
  v_row     chat_attachment%ROWTYPE;
  v_out     jsonb := '[]'::jsonb;
  v_seen    uuid[] := '{}';
  v_voice   int := 0;
  v_replay  boolean;
BEGIN
  IF jsonb_typeof(NEW.attachments) IS DISTINCT FROM 'array'
     OR jsonb_array_length(NEW.attachments) = 0 THEN
    RETURN NEW;
  END IF;

  IF jsonb_array_length(NEW.attachments) > 10 THEN
    RAISE EXCEPTION 'a chat message carries at most 10 files, not %', jsonb_array_length(NEW.attachments)
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_attachment_limit';
  END IF;

  FOR v_element IN SELECT value FROM jsonb_array_elements(NEW.attachments) LOOP
    BEGIN
      v_id := (v_element ->> 'id')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      v_id := NULL;
    END;

    IF jsonb_typeof(v_element) IS DISTINCT FROM 'object' OR v_id IS NULL THEN
      RAISE EXCEPTION 'a chat message''s attachments name uploads by id'
        USING ERRCODE = 'check_violation',
              CONSTRAINT = 'chat_message_attachment_is_an_upload',
              HINT = 'Upload the file to the channel first, then send {"id": "<upload id>"}.';
    END IF;

    IF v_id = ANY (v_seen) THEN
      RAISE EXCEPTION 'upload % is named twice on one message', v_id
        USING ERRCODE = 'check_violation',
              CONSTRAINT = 'chat_message_attachment_is_an_upload';
    END IF;
    v_seen := v_seen || v_id;

    SELECT * INTO v_row
      FROM chat_attachment a
     WHERE a.tenant_id = NEW.tenant_id AND a.id = v_id
       FOR UPDATE;

    IF NOT FOUND
       OR v_row.channel_id <> NEW.channel_id
       OR v_row.uploader_user_id <> NEW.author_user_id THEN
      RAISE EXCEPTION 'upload % is not one this author made into chat channel %', v_id, NEW.channel_id
        USING ERRCODE = 'check_violation',
              CONSTRAINT = 'chat_message_attachment_is_an_upload';
    END IF;

    IF v_row.message_id IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM chat_message m
         WHERE m.tenant_id = NEW.tenant_id AND m.id = v_row.message_id
           AND m.author_user_id = NEW.author_user_id
           AND m.idempotency_key = NEW.idempotency_key) INTO v_replay;
      IF NOT v_replay THEN
        RAISE EXCEPTION 'upload % has already been sent in another message', v_id
          USING ERRCODE = 'check_violation',
                CONSTRAINT = 'chat_message_attachment_sent_once',
                HINT = 'Upload it again to send it again.';
      END IF;
    END IF;

    IF v_row.kind = 'voice' THEN
      v_voice := v_voice + 1;
      IF v_voice > 1 THEN
        RAISE EXCEPTION 'a chat message carries at most one voice note'
          USING ERRCODE = 'check_violation',
                CONSTRAINT = 'chat_message_attachment_limit';
      END IF;
    END IF;

    v_out := v_out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', v_row.id,
      'kind', v_row.kind,
      'contentType', v_row.content_type,
      'bytes', v_row.byte_size,
      'fileName', v_row.file_name,
      'durationMs', v_row.duration_ms,
      'width', v_row.width,
      'height', v_row.height)));
  END LOOP;

  NEW.attachments := v_out;
  RETURN NEW;
END;
$$;

CREATE TRIGGER chat_message_attachments_are_uploads
  BEFORE INSERT ON chat_message
  FOR EACH ROW EXECUTE FUNCTION chat_message_attachments_are_uploads();

/*
 * And the uploads now belong to the message. AFTER INSERT, so only a message
 * that was actually written takes them - a replay writes nothing and takes
 * nothing.
 */
CREATE FUNCTION chat_message_takes_its_attachments() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF jsonb_array_length(NEW.attachments) = 0 THEN
    RETURN NULL;
  END IF;

  UPDATE chat_attachment a
     SET message_id = NEW.id, attached_at = now()
   WHERE a.tenant_id = NEW.tenant_id
     AND a.id IN (SELECT (e ->> 'id')::uuid FROM jsonb_array_elements(NEW.attachments) e)
     AND a.message_id IS NULL;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_message_takes_its_attachments
  AFTER INSERT ON chat_message
  FOR EACH ROW EXECUTE FUNCTION chat_message_takes_its_attachments();

-- -------------------------------------------------------------- who reads it

/*
 * Whether this person may have this file's bytes, as far as the seat rule
 * goes: its uploader, before it is sent; and once sent, whoever reads its
 * message (0056's chat_message_readable_by - the moderator, a seat that held
 * it, its author). A review at A and the withdrawn-body mask are the API's,
 * from grants this database does not evaluate, exactly as for the message.
 */
CREATE FUNCTION chat_attachment_readable_by(p_tenant uuid, p_attachment uuid, p_reader uuid)
  RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT coalesce((
    SELECT CASE
             WHEN a.message_id IS NULL THEN a.uploader_user_id = p_reader
             ELSE chat_message_readable_by(a.tenant_id, a.message_id, p_reader)
           END
      FROM chat_attachment a
     WHERE a.tenant_id = p_tenant AND a.id = p_attachment), false)
$$;

-- -------------------------------------------------------------------- RLS

ALTER TABLE chat_attachment ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_attachment FORCE  ROW LEVEL SECURITY;

CREATE POLICY chat_attachment_isolation ON chat_attachment
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: full retention, as for the message it went out in.
GRANT SELECT, INSERT, UPDATE ON chat_attachment TO ai_school_app;
GRANT EXECUTE ON FUNCTION chat_attachment_readable_by(uuid, uuid, uuid) TO ai_school_app;
