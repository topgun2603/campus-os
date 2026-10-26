-- The change feed's cursor and its tombstones. S3-MOB-03, under ADR 0011.
--
-- The phones keep a local copy of the rows their user may see and ask the API
-- "what changed since <cursor>". That question needs two things the schema did
-- not have: an order to page through that no concurrent write can slip behind,
-- and a record of rows that went away, because a row that is gone cannot be
-- returned by a query that reads rows.
--
-- WHY NOT updated_at. The obvious cursor is (updated_at, id), and it skips
-- rows. now() is the transaction's start time, not its commit time: a
-- transaction that began at 10:00:00.100 and commits at 10:00:00.900 writes
-- rows stamped .100, and a phone that pulled at .500 - after a faster
-- transaction stamped .300 had committed - already holds a cursor past .100.
-- The slow transaction's rows are never sent. Two commits in one millisecond
-- is the same bug at a smaller scale.
--
-- WHY NOT A SEQUENCE ALONE. A bigint from a sequence is unique and monotonic
-- in the order values are *taken*, and it skips rows for the same reason:
-- transaction A takes 10, transaction B takes 11 and commits first, a phone
-- reads 11 and moves its cursor there, then A commits 10 behind it.
--
-- WHAT THIS DOES. Every synced row carries
--
--   sync_xid  the id of the transaction that last wrote it (xid8: 64 bits,
--             so it never wraps), and
--   sync_seq  a value from one sequence, which orders rows inside a
--             transaction and makes every position unique.
--
-- The feed pages through (sync_xid, sync_seq) and holds back every row whose
-- transaction is at or past the snapshot's xmin - the oldest transaction still
-- running. Every xid below xmin belongs to a transaction that has finished, so
-- a row stamped with one is either visible now or never will be; and any
-- transaction that commits later has an xid at or above that xmin, which is
-- above any cursor the feed has handed out. So no row can ever land behind a
-- cursor. The cost is that one long-running transaction delays the feed for
-- everybody until it ends - it delays, it never loses - which is the trade
-- the ADR asks S3-OPS-02 to measure.
--
-- Set by trigger on insert and update, so no caller can forget it or forge it.
--
-- BACKFILL. The columns are added with volatile defaults, which Postgres
-- evaluates once per existing row while it rewrites the table: every existing
-- row gets this migration's transaction id and its own sequence value. That is
-- the only thing written - no UPDATE runs, so no updated_at moves and no
-- attendance trigger fires - and the defaults are dropped afterwards so the
-- trigger is the one writer.

-- ------------------------------------------------------------------ the clock

CREATE SEQUENCE sync_change_seq AS bigint;
GRANT USAGE ON SEQUENCE sync_change_seq TO ai_school_app;

CREATE FUNCTION sync_stamp() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
BEGIN
  -- The top-level transaction, even inside a savepoint: it is the commit of
  -- the whole transaction that makes the row visible.
  NEW.sync_xid := pg_current_xact_id();
  NEW.sync_seq := nextval('public.sync_change_seq');
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION sync_stamp() IS
  'Stamps a synced row with its writing transaction and a change sequence. See 0041.';

-- The four tables the first feeds serve (S3-MOB-03). The rest of what the apps
-- show - timetable, results, chat, LMS - is S3-MOB-13, and adds itself here.
ALTER TABLE student
  ADD COLUMN sync_xid xid8   NOT NULL DEFAULT pg_current_xact_id(),
  ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_change_seq');
ALTER TABLE section
  ADD COLUMN sync_xid xid8   NOT NULL DEFAULT pg_current_xact_id(),
  ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_change_seq');
ALTER TABLE class
  ADD COLUMN sync_xid xid8   NOT NULL DEFAULT pg_current_xact_id(),
  ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_change_seq');
-- Partitioned: the column and its backfill reach every partition, the default
-- one included.
ALTER TABLE attendance_mark
  ADD COLUMN sync_xid xid8   NOT NULL DEFAULT pg_current_xact_id(),
  ADD COLUMN sync_seq bigint NOT NULL DEFAULT nextval('sync_change_seq');

ALTER TABLE student         ALTER COLUMN sync_xid DROP DEFAULT, ALTER COLUMN sync_seq DROP DEFAULT;
ALTER TABLE section         ALTER COLUMN sync_xid DROP DEFAULT, ALTER COLUMN sync_seq DROP DEFAULT;
ALTER TABLE class           ALTER COLUMN sync_xid DROP DEFAULT, ALTER COLUMN sync_seq DROP DEFAULT;
ALTER TABLE attendance_mark ALTER COLUMN sync_xid DROP DEFAULT, ALTER COLUMN sync_seq DROP DEFAULT;

-- Named to sort last among each table's BEFORE triggers, so the stamp is the
-- final word on the row that is written.
CREATE TRIGGER zz_sync_stamp BEFORE INSERT OR UPDATE ON student
  FOR EACH ROW EXECUTE FUNCTION sync_stamp();
CREATE TRIGGER zz_sync_stamp BEFORE INSERT OR UPDATE ON section
  FOR EACH ROW EXECUTE FUNCTION sync_stamp();
CREATE TRIGGER zz_sync_stamp BEFORE INSERT OR UPDATE ON class
  FOR EACH ROW EXECUTE FUNCTION sync_stamp();
CREATE TRIGGER zz_sync_stamp BEFORE INSERT OR UPDATE ON attendance_mark
  FOR EACH ROW EXECUTE FUNCTION sync_stamp();

-- tenant_id leads because row level security adds it to every query.
CREATE INDEX student_sync_idx         ON student         (tenant_id, sync_xid, sync_seq);
CREATE INDEX section_sync_idx         ON section         (tenant_id, sync_xid, sync_seq);
CREATE INDEX class_sync_idx           ON class           (tenant_id, sync_xid, sync_seq);
CREATE INDEX attendance_mark_sync_idx ON attendance_mark (tenant_id, sync_xid, sync_seq);

-- --------------------------------------------------------------- tombstones

/*
 * A row that went away, or a student who moved.
 *
 * `deleted`: the row is gone. `moved`: a student's campus or section changed,
 * so whoever reached them through the old one may not any more - and nor their
 * attendance, which did not change at all and so would never appear in a feed
 * of changed rows. That is the case the ADR calls the most likely to be got
 * wrong: a teacher's phone holding a child who left the section yesterday.
 *
 * Each records WHERE the row was (branch, section, student) and nothing else
 * about it - not a name, not a mark - so a tombstone is evaluated against the
 * caller's reach exactly as the row was, and sent only to somebody who reached
 * that place and does not reach the row now. Who that is, is decided at read
 * time by the same ScopeService rules every other read uses; nothing here is
 * a second permission model.
 *
 * Reach that changes without any row moving - a teacher given another section,
 * a parent unlinked from a child - is not recorded here. The feed sees it as a
 * change in the caller's reach fingerprint and starts that table over; see
 * services/api/src/sync/sync.service.ts.
 */
CREATE TABLE sync_tombstone (
  tenant_id   uuid   NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  -- The feed's table: 'student' or 'attendance_mark'.
  table_name  text   NOT NULL,
  row_id      uuid   NOT NULL,
  reason      text   NOT NULL,
  -- Where the row was. No foreign keys: the places can be gone too.
  branch_id   uuid,
  section_id  uuid,
  student_id  uuid,
  sync_xid    xid8   NOT NULL DEFAULT pg_current_xact_id(),
  sync_seq    bigint NOT NULL DEFAULT nextval('sync_change_seq'),
  created_at  timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (sync_seq),
  CONSTRAINT sync_tombstone_table_known CHECK (table_name IN ('student', 'attendance_mark')),
  CONSTRAINT sync_tombstone_reason_known CHECK (reason IN ('deleted', 'moved'))
);

CREATE INDEX sync_tombstone_feed_idx ON sync_tombstone (tenant_id, table_name, sync_xid, sync_seq);

ALTER TABLE sync_tombstone ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_tombstone FORCE  ROW LEVEL SECURITY;

CREATE POLICY sync_tombstone_isolation ON sync_tombstone
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- Written by the triggers below, in the transaction of the write that caused
-- it, as the role that made that write. Never updated, never deleted by a
-- request: pruning is an operation (S3-MOB-13).
GRANT SELECT, INSERT ON sync_tombstone TO ai_school_app;

CREATE FUNCTION sync_student_left() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO sync_tombstone (tenant_id, table_name, row_id, reason, branch_id, section_id, student_id)
  VALUES (OLD.tenant_id, 'student', OLD.id,
          CASE WHEN TG_OP = 'DELETE' THEN 'deleted' ELSE 'moved' END,
          OLD.branch_id, OLD.section_id, OLD.id);
  RETURN NULL;
END;
$$;

CREATE TRIGGER sync_student_moved AFTER UPDATE OF branch_id, section_id ON student
  FOR EACH ROW
  WHEN (OLD.branch_id IS DISTINCT FROM NEW.branch_id
        OR OLD.section_id IS DISTINCT FROM NEW.section_id)
  EXECUTE FUNCTION sync_student_left();
CREATE TRIGGER sync_student_deleted AFTER DELETE ON student
  FOR EACH ROW EXECUTE FUNCTION sync_student_left();

-- The request role cannot delete a mark (0010), but a student's deletion
-- cascades to theirs, and the owner can. Either way the phone hears of it.
CREATE FUNCTION sync_attendance_mark_deleted() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO sync_tombstone (tenant_id, table_name, row_id, reason, branch_id, section_id, student_id)
  VALUES (OLD.tenant_id, 'attendance_mark', OLD.id, 'deleted', OLD.branch_id,
          (SELECT s.section_id FROM student s WHERE s.id = OLD.student_id), OLD.student_id);
  RETURN NULL;
END;
$$;

CREATE TRIGGER sync_attendance_mark_deleted AFTER DELETE ON attendance_mark
  FOR EACH ROW EXECUTE FUNCTION sync_attendance_mark_deleted();
