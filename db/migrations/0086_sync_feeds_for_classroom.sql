-- The change feed reaches timetable, results, chat and the library. S3-MOB-13.
--
-- 0041 built the engine and four feeds. This puts the rest of what the apps
-- show on the same clock - each table stamped by sync_stamp() on every write,
-- exactly as 0041 stamps student - and teaches sync_tombstone the ways each of
-- them leaves somebody's reach.
--
-- STAMPED HERE
--
--   timetable_entry   a lesson in the week.
--   exam_mark         a mark; served only while its sheet is published.
--   exam_mark_sheet   the sheet's state. Publishing writes no mark, so the
--                     feed sends every mark of a sheet at the sheet's own
--                     position when it is published, and removes them when it
--                     is reopened.
--   chat_channel      a conversation's own row (name, topic, status).
--   content_item      a library item.
--   content_progress  how far a child got through one.
--
-- chat_message is not stamped here: 0059 already stamps it (change_xid,
-- change_seq) for chat's own catch-up, and the sync feed reads chat through
-- that, so a message has one clock, not two.
--
-- BACKFILL, as in 0041: volatile defaults evaluated once per existing row
-- while the table is rewritten, then dropped, so no UPDATE runs and no
-- updated_at, mark lock or progress trigger fires.

ALTER TABLE timetable_entry
  ADD COLUMN sync_xid xid8   NOT NULL DEFAULT pg_current_xact_id(),
  ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_change_seq');
ALTER TABLE exam_mark
  ADD COLUMN sync_xid xid8   NOT NULL DEFAULT pg_current_xact_id(),
  ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_change_seq');
ALTER TABLE exam_mark_sheet
  ADD COLUMN sync_xid xid8   NOT NULL DEFAULT pg_current_xact_id(),
  ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_change_seq');
ALTER TABLE chat_channel
  ADD COLUMN sync_xid xid8   NOT NULL DEFAULT pg_current_xact_id(),
  ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_change_seq');
ALTER TABLE content_item
  ADD COLUMN sync_xid xid8   NOT NULL DEFAULT pg_current_xact_id(),
  ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_change_seq');
ALTER TABLE content_progress
  ADD COLUMN sync_xid xid8   NOT NULL DEFAULT pg_current_xact_id(),
  ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_change_seq');

ALTER TABLE timetable_entry  ALTER COLUMN sync_xid DROP DEFAULT, ALTER COLUMN sync_seq DROP DEFAULT;
ALTER TABLE exam_mark        ALTER COLUMN sync_xid DROP DEFAULT, ALTER COLUMN sync_seq DROP DEFAULT;
ALTER TABLE exam_mark_sheet  ALTER COLUMN sync_xid DROP DEFAULT, ALTER COLUMN sync_seq DROP DEFAULT;
ALTER TABLE chat_channel     ALTER COLUMN sync_xid DROP DEFAULT, ALTER COLUMN sync_seq DROP DEFAULT;
ALTER TABLE content_item     ALTER COLUMN sync_xid DROP DEFAULT, ALTER COLUMN sync_seq DROP DEFAULT;
ALTER TABLE content_progress ALTER COLUMN sync_xid DROP DEFAULT, ALTER COLUMN sync_seq DROP DEFAULT;

CREATE TRIGGER zz_sync_stamp BEFORE INSERT OR UPDATE ON timetable_entry
  FOR EACH ROW EXECUTE FUNCTION sync_stamp();
CREATE TRIGGER zz_sync_stamp BEFORE INSERT OR UPDATE ON exam_mark
  FOR EACH ROW EXECUTE FUNCTION sync_stamp();
CREATE TRIGGER zz_sync_stamp BEFORE INSERT OR UPDATE ON exam_mark_sheet
  FOR EACH ROW EXECUTE FUNCTION sync_stamp();
CREATE TRIGGER zz_sync_stamp BEFORE INSERT OR UPDATE ON chat_channel
  FOR EACH ROW EXECUTE FUNCTION sync_stamp();
CREATE TRIGGER zz_sync_stamp BEFORE INSERT OR UPDATE ON content_item
  FOR EACH ROW EXECUTE FUNCTION sync_stamp();
CREATE TRIGGER zz_sync_stamp BEFORE INSERT OR UPDATE ON content_progress
  FOR EACH ROW EXECUTE FUNCTION sync_stamp();

CREATE INDEX timetable_entry_sync_idx  ON timetable_entry  (tenant_id, sync_xid, sync_seq);
CREATE INDEX exam_mark_sync_idx        ON exam_mark        (tenant_id, sync_xid, sync_seq);
CREATE INDEX exam_mark_sheet_sync_idx  ON exam_mark_sheet  (tenant_id, sync_xid, sync_seq);
CREATE INDEX chat_channel_sync_idx     ON chat_channel     (tenant_id, sync_xid, sync_seq);
CREATE INDEX content_item_sync_idx     ON content_item     (tenant_id, sync_xid, sync_seq);
CREATE INDEX content_progress_sync_idx ON content_progress (tenant_id, sync_xid, sync_seq);

-- --------------------------------------------------------------- tombstones

/*
 * The new feeds' tables, and one more thing a tombstone may record about
 * where a row was: whose it was by teaching. A lesson reaches its teacher
 * wherever the section is, so a lesson handed to another teacher has left the
 * first one's phone without being deleted, and the only way to tell them is
 * to remember it was theirs. A login, never a name.
 *
 * As in 0041, a tombstone records WHERE a row was and nothing about it, and
 * who is told is decided at read time by the same reach rule the row is read
 * under.
 */
ALTER TABLE sync_tombstone ADD COLUMN staff_user_id uuid;

ALTER TABLE sync_tombstone DROP CONSTRAINT sync_tombstone_table_known;
ALTER TABLE sync_tombstone ADD CONSTRAINT sync_tombstone_table_known
  CHECK (table_name IN ('student', 'attendance_mark', 'timetable_entry', 'exam_mark',
                        'content_item', 'content_progress'));

-- A lesson deleted (a re-solved week replaces the old one), moved to another
-- section, or handed to another teacher.
CREATE FUNCTION sync_timetable_entry_left() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO sync_tombstone (tenant_id, table_name, row_id, reason, branch_id, section_id,
                              staff_user_id)
  VALUES (OLD.tenant_id, 'timetable_entry', OLD.id,
          CASE WHEN TG_OP = 'DELETE' THEN 'deleted' ELSE 'moved' END,
          OLD.branch_id, OLD.section_id,
          (SELECT st.user_id FROM staff st WHERE st.id = OLD.teacher_staff_id));
  RETURN NULL;
END;
$$;

CREATE TRIGGER sync_timetable_entry_moved AFTER UPDATE OF section_id, teacher_staff_id
  ON timetable_entry
  FOR EACH ROW
  WHEN (OLD.section_id IS DISTINCT FROM NEW.section_id
        OR OLD.teacher_staff_id IS DISTINCT FROM NEW.teacher_staff_id)
  EXECUTE FUNCTION sync_timetable_entry_left();
CREATE TRIGGER sync_timetable_entry_deleted AFTER DELETE ON timetable_entry
  FOR EACH ROW EXECUTE FUNCTION sync_timetable_entry_left();

-- A mark deleted. Where the child was, as for attendance (0041).
CREATE FUNCTION sync_student_row_deleted() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO sync_tombstone (tenant_id, table_name, row_id, reason, branch_id, section_id, student_id)
  SELECT OLD.tenant_id, TG_TABLE_NAME, OLD.id, 'deleted', s.branch_id, s.section_id, OLD.student_id
    FROM (SELECT 1) one
    LEFT JOIN student s ON s.id = OLD.student_id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER sync_exam_mark_deleted AFTER DELETE ON exam_mark
  FOR EACH ROW EXECUTE FUNCTION sync_student_row_deleted();
CREATE TRIGGER sync_content_progress_deleted AFTER DELETE ON content_progress
  FOR EACH ROW EXECUTE FUNCTION sync_student_row_deleted();

-- A library item deleted, moved to another campus, or taken out of review
-- (approved content is what most people read). Its old campus; NULL is the
-- whole school, as on the row.
CREATE FUNCTION sync_content_item_left() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO sync_tombstone (tenant_id, table_name, row_id, reason, branch_id)
  VALUES (OLD.tenant_id, 'content_item', OLD.id,
          CASE WHEN TG_OP = 'DELETE' THEN 'deleted' ELSE 'moved' END, OLD.branch_id);
  RETURN NULL;
END;
$$;

CREATE TRIGGER sync_content_item_moved AFTER UPDATE OF branch_id, school_review_state
  ON content_item
  FOR EACH ROW
  WHEN (OLD.branch_id IS DISTINCT FROM NEW.branch_id
        OR OLD.school_review_state IS DISTINCT FROM NEW.school_review_state)
  EXECUTE FUNCTION sync_content_item_left();
CREATE TRIGGER sync_content_item_deleted AFTER DELETE ON content_item
  FOR EACH ROW EXECUTE FUNCTION sync_content_item_left();
