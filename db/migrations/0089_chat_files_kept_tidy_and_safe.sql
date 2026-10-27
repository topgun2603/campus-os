-- Chat files kept tidy and safe: retention, measured voice notes, scanning.
-- S3-OPS-04.
--
-- 0060 made a chat file a row and said "never deleted". That was right for a
-- file that went out in a message - it is part of the record, and a withdrawn
-- message's files stay locked with it (D16) - and wrong for an upload that
-- never was sent: a photo picked and abandoned stayed for ever. And 0060 took
-- a voice note's length from the phone, and let a document in without looking
-- inside it.
--
-- Three decisions.
--
-- **Only an unsent upload can be deleted.** DELETE is granted to the app role,
-- and a trigger refuses it for any row that belongs to a message - sent,
-- withdrawn or held. The sweep is the API's job (it also removes the bytes);
-- the rule that it can only ever reach an unsent file is the database's.
--
-- **A document carries what the scan found.** scan_status says clean,
-- unscannable (could not be read - encrypted, damaged, scanner down: flagged,
-- never silently passed) or quarantined (a macro, a script, a launch action,
-- or the scanner's own FOUND). A quarantined upload can never be attached.
-- Images are re-encoded and voice notes are audio; neither is scanned, and
-- both say 'not_required'.
--
-- **A voice note's length is measured.** duration_ms already exists and is
-- already frozen by 0060; what changes is who fills it (the API, from the
-- bytes), so no schema change is needed for it.

ALTER TABLE chat_attachment
  ADD COLUMN scan_status text NOT NULL DEFAULT 'not_required',
  ADD COLUMN scan_detail text,
  ADD COLUMN scanner     text,
  ADD COLUMN scanned_at  timestamptz,
  ADD CONSTRAINT chat_attachment_scan_status_known CHECK (
    scan_status IN ('not_required', 'clean', 'unscannable', 'quarantined')),
  ADD CONSTRAINT chat_attachment_scan_recorded CHECK (
    (scan_status = 'not_required') = (scanned_at IS NULL)),
  ADD CONSTRAINT chat_attachment_quarantine_is_unsent CHECK (
    scan_status <> 'quarantined' OR message_id IS NULL);

COMMENT ON COLUMN chat_attachment.scan_status IS
  'not_required (photo, voice) | clean | unscannable (flagged: could not be read) | quarantined (never attachable).';

-- The sweep finds old unsent uploads without reading the table.
CREATE INDEX chat_attachment_unsent_idx
  ON chat_attachment (tenant_id, created_at) WHERE message_id IS NULL;

/*
 * A quarantined upload cannot be attached. BEFORE UPDATE, so the message that
 * names it rolls back with it (the attach is an AFTER INSERT on the message).
 */
CREATE FUNCTION chat_attachment_quarantine_is_final() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.scan_status = 'quarantined'
     AND (NEW.message_id IS NOT NULL OR NEW.scan_status IS DISTINCT FROM OLD.scan_status) THEN
    RAISE EXCEPTION 'chat attachment % is quarantined and cannot be sent', OLD.id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_attachment_quarantined';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER chat_attachment_quarantine_is_final
  BEFORE UPDATE ON chat_attachment
  FOR EACH ROW EXECUTE FUNCTION chat_attachment_quarantine_is_final();

/*
 * A file in a message is part of its record. Only an unsent upload goes.
 */
CREATE FUNCTION chat_attachment_only_unsent_may_go() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.message_id IS NOT NULL THEN
    RAISE EXCEPTION 'chat attachment % belongs to a message and is kept with it', OLD.id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_attachment_sent_is_kept',
            HINT = 'Only an upload that was never sent can be deleted.';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER chat_attachment_only_unsent_may_go
  BEFORE DELETE ON chat_attachment
  FOR EACH ROW EXECUTE FUNCTION chat_attachment_only_unsent_may_go();

GRANT DELETE ON chat_attachment TO ai_school_app;

COMMENT ON TABLE chat_attachment IS
  'A file uploaded into a chat channel. Attached to one message, once, by trigger. Kept with its message for good; an upload never sent is swept after 7 days.';
