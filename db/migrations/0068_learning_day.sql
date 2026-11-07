-- The days a learner learned (S3-API-32).
--
-- Found by the student app (S3-MOB-07): its Today screen has a streak card,
-- and nothing recorded which days a pupil learned on, so the card was hidden
-- rather than invented. content_progress cannot answer it. It is one row per
-- child per lesson - the high-water mark of how far they got - and it keeps
-- the first day and the last day it heard about that lesson and nothing in
-- between. A child who watched the same video on Monday and Tuesday has one
-- row, and Monday is gone.
--
-- So this is one row per child per day on which something they did moved
-- forward, written in the same statement as the progress itself.
--
-- WHICH DAY. The school's day, Asia/Kolkata, on the server's clock when we
-- heard it - never the phone's. A phone's clock is the one thing a child who
-- wants a longer streak can change, and client_ts is kept on content_progress
-- for disputes precisely because it is untrusted. The cost is honest and
-- known: a phone that was offline all weekend credits Saturday's learning to
-- Monday, the day it reached us.
--
-- WHAT COUNTS. A day is recorded when a write actually advanced something: a
-- lesson watched further, more time spent on it, a lesson finished, or a
-- checkpoint attempt that is not a replay of the last one. A replayed packet
-- advances nothing - content_progress_monotonic clamps it to what is already
-- stored - so a queue that resends Friday's packets on Saturday morning
-- leaves Saturday unrecorded. That is the whole reason this is derived at
-- write time rather than from timestamps afterwards: only the write knows
-- whether it changed anything.
--
-- No audit_event, for the reason 0034 gives the progress heartbeat this rides
-- on: it is a tally of the heartbeat, not a decision anybody made. A
-- checkpoint, which is a decision, is already audited where it is written.

CREATE TABLE learning_day (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  -- The child's campus when the day was recorded.
  branch_id     uuid NOT NULL,
  student_id    uuid NOT NULL,

  -- The school's calendar day on which we heard of it.
  learned_on    date NOT NULL,

  -- What moved, that day: 'lesson' (watch progress or a finished lesson) and
  -- 'checkpoint'. 'practice' and 'homework' are reserved for the submissions
  -- the student app will send when those exist, so recording them later is a
  -- write rather than a migration.
  kinds         text[] NOT NULL,
  -- How many writes advanced something that day. Not shown to anybody yet;
  -- kept because "learned" and "opened the app once" will be asked apart.
  activities    int NOT NULL DEFAULT 1,

  first_at      timestamptz NOT NULL DEFAULT now(),
  last_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT learning_day_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT learning_day_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- CASCADE, as content_progress does: the day is the child's, and goes with them.
  CONSTRAINT learning_day_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT learning_day_tenant_scoped_key UNIQUE (tenant_id, id),

  -- One row per child per day, which is what makes a second packet that day
  -- a second activity rather than a second day.
  CONSTRAINT learning_day_once_a_day UNIQUE (tenant_id, student_id, learned_on),

  CONSTRAINT learning_day_kinds_known
    CHECK (cardinality(kinds) > 0
           AND kinds <@ ARRAY['lesson', 'checkpoint', 'practice', 'homework']::text[]),
  CONSTRAINT learning_day_activities_positive CHECK (activities > 0),
  CONSTRAINT learning_day_times_ordered CHECK (last_at >= first_at)
);

COMMENT ON TABLE learning_day IS
  'One row per child per school day (Asia/Kolkata, server clock) on which a write advanced their learning. A replay advances nothing and records nothing.';

ALTER TABLE learning_day ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_day FORCE  ROW LEVEL SECURITY;

CREATE POLICY learning_day_isolation ON learning_day
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a day once learned stays learned. The student's own deletion
-- takes it, by the cascade above.
GRANT SELECT, INSERT, UPDATE ON learning_day TO campus_os_app;

/*
 * The history there is.
 *
 * content_progress knows one day per child per lesson for certain: the day
 * its row was created, on the server's clock, which is the day we first heard
 * the child had done something with that lesson. Rows that record nothing
 * done - opened at 0:00, nothing watched, nothing sat - are left out. Later
 * days of the same lesson were never kept anywhere and cannot be recovered;
 * a streak before this migration is therefore a floor, never an inflation.
 */
INSERT INTO learning_day (tenant_id, branch_id, student_id, learned_on, kinds, activities, first_at, last_at)
SELECT cp.tenant_id,
       s.branch_id,
       cp.student_id,
       (cp.created_at AT TIME ZONE 'Asia/Kolkata')::date,
       array_agg(DISTINCT CASE WHEN ci.kind = 'checkpoint' THEN 'checkpoint' ELSE 'lesson' END),
       count(*),
       min(cp.created_at),
       max(cp.created_at)
  FROM content_progress cp
  JOIN student s ON s.id = cp.student_id AND s.tenant_id = cp.tenant_id
  JOIN content_item ci ON ci.id = cp.content_item_id AND ci.tenant_id = cp.tenant_id
 WHERE cp.watched_ms > 0
    OR cp.furthest_position_ms > 0
    OR cp.completed_at IS NOT NULL
    OR cp.attempts > 0
 GROUP BY cp.tenant_id, s.branch_id, cp.student_id, (cp.created_at AT TIME ZONE 'Asia/Kolkata')::date;
