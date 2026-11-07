-- audit_event: what happened, who did it, and what the row looked like before.
--
-- Written in the same transaction as the mutation it describes, which is what
-- makes the guarantee in CLAUDE.md true in both directions: a mutation without
-- an audit event cannot commit, and an audit event that fails to write takes
-- the mutation down with it. No queue, no listener, no after-the-fact job -
-- those all have a window in which the mutation is durable and the record of it
-- is not.
--
-- Append-only. Partitioned monthly, because the retention story for an ERP is
-- "keep years of it", and dropping a partition is instant where deleting
-- millions of rows is an outage.

-- ------------------------------------------------------------------- the table

CREATE TABLE audit_event (
  id            uuid NOT NULL DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL REFERENCES tenant(id) ON DELETE RESTRICT,
  branch_id     uuid,

  -- Partition key, so it is part of the primary key. Postgres requires the
  -- partition key in every unique constraint on a partitioned table.
  occurred_at   timestamptz NOT NULL DEFAULT now(),

  -- Deliberately NOT a foreign key, and neither is entity_id.
  --
  -- An audit record has to outlive the thing it describes. A student leaves and
  -- their row is deleted; a staff account is removed. If those were foreign
  -- keys, the database would face a choice between deleting the history
  -- (defeating the point) and refusing the deletion (making it impossible to
  -- ever remove anyone). So the ids are recorded, and actor_label carries who
  -- it was in a form that survives them.
  actor_user_id uuid,
  actor_label   text,
  actor_kind    text NOT NULL DEFAULT 'user',

  -- 'student.created', 'invoice.voided'. Two segments, so the trail can be
  -- filtered by subject without parsing prose.
  action        text NOT NULL,
  entity_type   text NOT NULL,
  entity_id     uuid,

  summary       text,
  -- The row before and after. NULL before means a creation; NULL after, a
  -- deletion. This is what makes the trail answer "what changed" rather than
  -- only "something changed".
  before        jsonb,
  after         jsonb,

  -- Correlates with application logs and traces (S1-INF-04).
  request_id    text,
  -- Groups every event written by one transaction, which is what makes a
  -- multi-table mutation readable as a single action later.
  txid          bigint NOT NULL DEFAULT (pg_current_xact_id()::text::bigint),

  PRIMARY KEY (id, occurred_at),

  CONSTRAINT audit_event_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT audit_event_actor_kind_known
    CHECK (actor_kind IN ('user', 'system', 'ai')),
  -- A human action must say which human. 'system' and 'ai' may not have one -
  -- and per CLAUDE.md an 'ai' event is a proposal, never a committed change.
  CONSTRAINT audit_event_human_actions_have_an_actor
    CHECK (actor_kind <> 'user' OR actor_user_id IS NOT NULL),
  CONSTRAINT audit_event_action_shape
    CHECK (action ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'),
  CONSTRAINT audit_event_says_something
    CHECK (before IS NOT NULL OR after IS NOT NULL OR summary IS NOT NULL)
) PARTITION BY RANGE (occurred_at);

COMMENT ON TABLE audit_event IS
  'Append-only. Written in the same transaction as the mutation it records.';

-- ---------------------------------------------------------------- append-only

CREATE FUNCTION audit_event_append_only() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_event is append-only; % is not permitted', TG_OP
    USING HINT = 'Correct a wrong record by writing a new event, not by editing the old one.';
END;
$$;

-- Belt and braces. The grants below already withhold UPDATE and DELETE from
-- campus_os_app; this covers every other role short of a superuser, including
-- whoever is holding a psql session open at 2am during an incident.
CREATE TRIGGER audit_event_is_append_only
  BEFORE UPDATE OR DELETE ON audit_event
  FOR EACH ROW EXECUTE FUNCTION audit_event_append_only();

-- ----------------------------------------------------------------- partitions

-- Creates one month's partition if it is not already there. Idempotent, so the
-- scheduled job that calls it ahead of time can run as often as it likes.
CREATE FUNCTION audit_event_ensure_partition(month date) RETURNS text
  LANGUAGE plpgsql
AS $$
DECLARE
  start_at date := date_trunc('month', month)::date;
  end_at   date := (date_trunc('month', month) + interval '1 month')::date;
  name     text := 'audit_event_' || to_char(start_at, 'YYYY_MM');
BEGIN
  IF to_regclass(name) IS NULL THEN
    EXECUTE format(
      'CREATE TABLE %I PARTITION OF audit_event FOR VALUES FROM (%L) TO (%L)',
      name, start_at, end_at
    );
  END IF;
  RETURN name;
END;
$$;

COMMENT ON FUNCTION audit_event_ensure_partition(date) IS
  'Idempotently creates the monthly partition covering the given date.';

-- Thirteen months ahead. A partition that does not exist when a write arrives
-- would send the row to the default partition, and rows in the default cannot
-- be covered by a partition created later without moving them first.
DO $$
DECLARE
  m int;
BEGIN
  FOR m IN -1..12 LOOP
    PERFORM audit_event_ensure_partition((date_trunc('month', now()) + (m || ' months')::interval)::date);
  END LOOP;
END;
$$;

-- The safety net, and only that.
--
-- Without it, an insert outside every range raises - and because the audit write
-- shares the mutation's transaction, that error would roll back the user's
-- action. Losing an audit row is bad; refusing a fee payment because nobody
-- created next year's partition is worse. Rows landing here mean the scheduled
-- maintenance stopped running, so it is worth alerting on.
CREATE TABLE audit_event_default PARTITION OF audit_event DEFAULT;

-- -------------------------------------------------------------------- indexes

-- Declared on the parent; Postgres creates them on every partition, existing
-- and future. tenant_id leads all three because row level security adds
-- `tenant_id = $current` to every query that reaches this table.

-- "What happened at this school recently", the default view of the trail.
CREATE INDEX audit_event_tenant_time_idx ON audit_event (tenant_id, occurred_at DESC);

-- "Everything that ever happened to this student", the question asked when
-- someone disputes a mark or a receipt.
CREATE INDEX audit_event_entity_idx
  ON audit_event (tenant_id, entity_type, entity_id, occurred_at DESC);

-- "What did this member of staff do", asked during an investigation.
CREATE INDEX audit_event_actor_idx
  ON audit_event (tenant_id, actor_user_id, occurred_at DESC)
  WHERE actor_user_id IS NOT NULL;

-- ------------------------------------------------------ isolation and grants

ALTER TABLE audit_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_event FORCE  ROW LEVEL SECURITY;

CREATE POLICY audit_event_isolation ON audit_event
  FOR ALL
  TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- SELECT and INSERT only. No UPDATE, no DELETE: the application has no
-- legitimate reason to change history, so it is not granted the ability to.
GRANT SELECT, INSERT ON audit_event TO campus_os_app;
GRANT EXECUTE ON FUNCTION audit_event_ensure_partition(date) TO campus_os_app;
