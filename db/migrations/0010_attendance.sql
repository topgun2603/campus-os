-- attendance_mark: who was in the room, marked from a phone that may have been
-- offline when it happened.
--
-- The handoff's sketch:
--
--   attendance_mark  [OFFLINE]
--     student_id, period_id   uuid
--     state                   enum(present|absent|late)
--     source                  enum(teacher|rfid|bus)
--     client_ts, synced_at    timestamptz
--     idempotency_key         text
--   "Replays must be idempotent; bus boarding pre-fills but teacher wins."
--
-- Three things it does not say, which the table has to decide.
--
-- **What a mark is a mark of.** period_id is here and is not a foreign key: the
-- timetable arrives with S3-DAT-01, and there is nothing to point at yet. Slice
-- one marks a day - "toggle roster, submit" - so attendance_date is the column
-- that always has a value and period_id narrows it when periods exist. A NULL
-- period means the day itself, and the unique key below treats two NULLs as the
-- same day rather than as two different ones, which is the opposite of what
-- Postgres does by default and the reason NULLS NOT DISTINCT is spelled out.
--
-- **What makes a replay a replay.** The idempotency key is what the device
-- sent, but it is not what stops the duplicate: the natural key does. One
-- student, one day, one period is one mark, and a phone that sends the same
-- roster four times because it never saw our reply still produces one row per
-- child. The key's job is to tell "the same mark again" from "the teacher
-- changed their mind", because the second is a correction worth recording and
-- the first is noise in the audit trail.
--
-- **Who wins.** "Teacher wins" cannot be settled by comparing timestamps: the
-- bus reader is a machine that syncs promptly and the teacher is a person on a
-- corridor wifi, so the wrong one is usually newer. It is settled by rank, and
-- the rank is in the database rather than in whichever service happens to be
-- writing.

-- ------------------------------------------------------------ source ranking

-- teacher > rfid > bus. A gate reader saying a child arrived does not overrule
-- the person who looked at the room, and a bus boarding least of all: it
-- records that a child got on a bus, which is not the same claim as being in
-- the class an hour later.
CREATE FUNCTION attendance_source_rank(source text) RETURNS int
  LANGUAGE sql IMMUTABLE STRICT
AS $$
  SELECT CASE source
    WHEN 'teacher' THEN 3
    WHEN 'rfid'    THEN 2
    WHEN 'bus'     THEN 1
    ELSE 0
  END
$$;

COMMENT ON FUNCTION attendance_source_rank(text) IS
  'Authority of an attendance source. Higher wins: teacher 3, rfid 2, bus 1.';

-- ------------------------------------------------------------------- the table

CREATE TABLE attendance_mark (
  id            uuid NOT NULL DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL REFERENCES tenant(id) ON DELETE RESTRICT,
  branch_id     uuid NOT NULL,

  student_id    uuid NOT NULL,

  -- The partition key, so it is in every unique constraint below. The date the
  -- attendance is *for*, not the date it arrived: a week of marks synced on
  -- Monday morning belongs in last week's register and in last week's
  -- partition.
  attendance_date date NOT NULL,

  -- Deliberately not a foreign key: `period` does not exist until S3-DAT-01.
  -- Recorded now because adding it later means a migration plus a backfill of
  -- every row, and because the unique key has to account for it from the start.
  period_id     uuid,

  state         text NOT NULL,
  source        text NOT NULL,

  -- Who marked it. Nullable, because a gate reader is not a person - and
  -- required when the source claims to be a teacher, which is the same rule
  -- audit_event applies to actor_user_id.
  marked_by_user_id uuid,

  -- When the device says it happened. Untrusted: it is a phone's clock, it can
  -- be wrong by hours, and nothing in this schema orders by it. It is kept
  -- because a teacher disputing a record needs to see what their own device
  -- claimed, and because the gap between the two timestamps is how long a
  -- school's marks spend sitting on phones.
  client_ts     timestamptz NOT NULL,
  -- When we received it. Ours, and the one to trust.
  synced_at     timestamptz NOT NULL DEFAULT now(),

  -- What the device called this submission. See the header: the natural key
  -- prevents the duplicate, this identifies the replay.
  idempotency_key text NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (id, attendance_date),

  CONSTRAINT attendance_mark_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT attendance_mark_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT attendance_mark_marker_same_tenant
    FOREIGN KEY (tenant_id, marked_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (marked_by_user_id),

  CONSTRAINT attendance_mark_state_known
    CHECK (state IN ('present', 'absent', 'late')),
  CONSTRAINT attendance_mark_source_known
    CHECK (source IN ('teacher', 'rfid', 'bus')),
  -- A mark attributed to a teacher must name the teacher. Otherwise "teacher
  -- wins" is a rule that lets an anonymous write beat a named one.
  CONSTRAINT attendance_mark_teacher_is_named
    CHECK (source <> 'teacher' OR marked_by_user_id IS NOT NULL),
  CONSTRAINT attendance_mark_idempotency_key_present
    CHECK (btrim(idempotency_key) <> ''),
  -- A device whose clock has run away is a bug worth seeing rather than a row
  -- worth keeping: a year either side is far wider than any real skew and far
  -- narrower than a typo in a date field.
  CONSTRAINT attendance_mark_client_ts_plausible
    CHECK (client_ts > attendance_date::timestamptz - interval '365 days'
       AND client_ts < attendance_date::timestamptz + interval '365 days')
) PARTITION BY RANGE (attendance_date);

COMMENT ON TABLE attendance_mark IS
  'One row per student per day per period. Written from devices that may have been offline; replays are idempotent by natural key.';
COMMENT ON COLUMN attendance_mark.client_ts IS
  'The device clock. Untrusted, never ordered by, kept for disputes.';
COMMENT ON COLUMN attendance_mark.period_id IS
  'NULL means the whole day. No foreign key until the timetable exists (S3-DAT-01).';

-- ------------------------------------------------------------- the natural key

-- One student, one day, one period, one mark.
--
-- NULLS NOT DISTINCT is the whole reason this is a constraint and not an
-- afterthought: by default Postgres treats every NULL as different, so a daily
-- mark - period_id NULL - would be duplicated on every replay while a
-- period-level mark was correctly deduplicated. That is the kind of bug that
-- shows up as a class of forty appearing to have two hundred marks a week after
-- a school goes live with patchy wifi.
CREATE UNIQUE INDEX attendance_mark_one_per_student_period
  ON attendance_mark (tenant_id, student_id, attendance_date, period_id)
  NULLS NOT DISTINCT;

-- The replay's own identity. Includes the date because a unique index on a
-- partitioned table must contain the partition key; the practical effect is
-- that a key is unique within a day, which is the scope a day's roster
-- submission has anyway.
CREATE UNIQUE INDEX attendance_mark_idempotency
  ON attendance_mark (tenant_id, attendance_date, idempotency_key);

-- ------------------------------------------------------------ teacher wins

CREATE FUNCTION attendance_mark_no_downgrade() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  -- A same-or-higher source may correct the mark. A lower one may not, and it
  -- is told rather than ignored: a bus feed silently failing to write is a
  -- feed nobody notices has stopped mattering.
  IF attendance_source_rank(NEW.source) < attendance_source_rank(OLD.source)
     AND NEW.state IS DISTINCT FROM OLD.state THEN
    RAISE EXCEPTION
      'attendance for student % on % was marked % by %; % may not overrule it',
      OLD.student_id, OLD.attendance_date, OLD.state, OLD.source, NEW.source
      USING HINT = 'Write the lower-ranked mark only where none exists: ON CONFLICT DO UPDATE ... WHERE attendance_source_rank(excluded.source) >= attendance_source_rank(attendance_mark.source).';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER attendance_mark_teacher_wins
  BEFORE UPDATE ON attendance_mark
  FOR EACH ROW EXECUTE FUNCTION attendance_mark_no_downgrade();

CREATE TRIGGER attendance_mark_set_updated_at
  BEFORE UPDATE ON attendance_mark
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------- partitions

CREATE FUNCTION attendance_mark_ensure_partition(month date) RETURNS text
  LANGUAGE plpgsql
AS $$
DECLARE
  start_at date := date_trunc('month', month)::date;
  end_at   date := (date_trunc('month', month) + interval '1 month')::date;
  name     text := 'attendance_mark_' || to_char(start_at, 'YYYY_MM');
BEGIN
  IF to_regclass(name) IS NULL THEN
    EXECUTE format(
      'CREATE TABLE %I PARTITION OF attendance_mark FOR VALUES FROM (%L) TO (%L)',
      name, start_at, end_at
    );
  END IF;
  RETURN name;
END;
$$;

COMMENT ON FUNCTION attendance_mark_ensure_partition(date) IS
  'Idempotently creates the monthly partition covering the given date.';

-- Wider than audit_event's window, and in both directions. A school going live
-- mid-year uploads the term behind it, and a device that has been in a drawer
-- since before the holidays syncs months late.
DO $$
DECLARE
  m int;
BEGIN
  FOR m IN -13..12 LOOP
    PERFORM attendance_mark_ensure_partition((date_trunc('month', now()) + (m || ' months')::interval)::date);
  END LOOP;
END;
$$;

-- The safety net. Same reasoning as audit_event: an insert outside every range
-- raises, and refusing a teacher's register because nobody created next term's
-- partition is a worse failure than a row landing somewhere untidy. Rows here
-- mean the scheduled maintenance stopped, so it is worth alerting on.
CREATE TABLE attendance_mark_default PARTITION OF attendance_mark DEFAULT;

-- -------------------------------------------------------------------- indexes

-- "Today's register for this section" - the query behind the attendance screen
-- and behind the dashboard's attendance KPI. tenant_id leads because row level
-- security adds it to every query that reaches this table.
CREATE INDEX attendance_mark_day_idx
  ON attendance_mark (tenant_id, branch_id, attendance_date);

-- "This child's attendance this term" - asked by a parent, by the risk model,
-- and by anyone printing a certificate.
CREATE INDEX attendance_mark_student_idx
  ON attendance_mark (tenant_id, student_id, attendance_date DESC);

-- "What has not been marked yet", which is the count the teacher's app shows
-- and the reason a head of department chases anybody.
CREATE INDEX attendance_mark_absent_idx
  ON attendance_mark (tenant_id, attendance_date, state)
  WHERE state <> 'present';

-- ------------------------------------------------------ isolation and grants

ALTER TABLE attendance_mark ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_mark FORCE  ROW LEVEL SECURITY;

CREATE POLICY attendance_mark_isolation ON attendance_mark
  FOR ALL
  TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE. A mark that was wrong is corrected by writing the right one, which
-- leaves both the correction and its audit_event; deleting it leaves a child
-- who was never marked at all, and no way to tell that from a register nobody
-- filled in.
GRANT SELECT, INSERT, UPDATE ON attendance_mark TO ai_school_app;
GRANT EXECUTE ON FUNCTION attendance_mark_ensure_partition(date) TO ai_school_app;
GRANT EXECUTE ON FUNCTION attendance_source_rank(text) TO ai_school_app;
