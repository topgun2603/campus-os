-- Row level security holds on every partition, not only the parent. S1-DAT-14.
--
-- A partition is a table of its own. Postgres applies a parent's policies to a
-- query that names the parent, and only to that: a query that names the
-- partition - SELECT * FROM audit_event_2026_10 - is checked against the
-- partition's own row level security, and until this file no partition had
-- any. audit_event and attendance_mark ENABLE and FORCE it on the parent; their
-- monthly and default partitions were plain tables.
--
-- Two roles could read through that gap:
--
--   * campus_os_app, wherever a grant on a partition reached it. 0071 found
--     every partition carrying all four privileges from a default the init
--     script set, and revoked them. The grant was the only wall left; this
--     makes it the second.
--   * The owner, wherever it is not a superuser - the master user on RDS.
--     FORCE on the parent binds the owner to its policies (0072 gave it a
--     narrow few); the partitions were not forced, so the owner read every
--     school's audit trail and attendance by naming a month.
--
-- THE FIX
--
-- Every partition gets ENABLE and FORCE, and a copy of each of its parent's
-- policies, under the same name, for the same roles, with the same predicates.
-- A copy rather than no policy at all, because "no policy" means "no rows" for
-- everyone and that is not what the parent says either: whoever may read a
-- school's rows through the parent reads exactly those through the partition,
-- and nothing else.
--
-- app_secure_partitions(parent) does it, for every partition the parent has,
-- and is idempotent: it drops the partition's policies and copies the parent's
-- afresh. The two *_ensure_partition functions call it after creating a month,
-- so a partition made later - by the scheduled job, or by a migration - is
-- born with it. A migration that changes a partitioned parent's policies calls
-- it again; db/test/partition-rls.test.mjs walks the catalogue and fails while
-- any partition's policies differ from its parent's.
--
-- Rejected:
--
--   * An event trigger on CREATE TABLE. Creating one needs a superuser, and
--     the owner that migrates production is not one (S1-DAT-12, S1-DAT-13).
--   * ENABLE and FORCE with no policies. campus_os_app reaches these tables
--     through the parents and has no grant on a partition, so for the API it
--     would change nothing; for the owner it would turn the policies 0072 gave
--     it on audit_event into nothing on the partition. A partition saying
--     something other than its parent is the thing being fixed.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Enables and forces row level security on every partition of
--     audit_event and attendance_mark, and copies the parents' policies onto
--     them. No row and no grant changes. Reached through the parent, as the
--     API reaches them, nothing changes at all: a partition's own policies are
--     not consulted for a query that names the parent.

-- ---------------------------------------------------------------- the copy

CREATE FUNCTION app_secure_partitions(parent regclass) RETURNS integer
  LANGUAGE plpgsql
AS $$
DECLARE
  part   regclass;
  pol    record;
  roles  text;
  n      integer := 0;
BEGIN
  FOR part IN
    SELECT t.relid
      FROM pg_partition_tree(parent) t
     WHERE t.relid <> parent
  LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', part);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', part);

    FOR pol IN SELECT polname FROM pg_policy WHERE polrelid = part LOOP
      EXECUTE format('DROP POLICY %I ON %s', pol.polname, part);
    END LOOP;

    -- The policy on the partition's own parent: a sub-partition copies the
    -- level above it, which by then holds the root's.
    FOR pol IN
      SELECT p.polname, p.polcmd, p.polpermissive, p.polroles,
             pg_get_expr(p.polqual, p.polrelid)      AS qual,
             pg_get_expr(p.polwithcheck, p.polrelid) AS checks
        FROM pg_policy p
       WHERE p.polrelid = (SELECT inhparent FROM pg_inherits WHERE inhrelid = part)
       ORDER BY p.polname
    LOOP
      SELECT string_agg(
               CASE WHEN r = 0 THEN 'PUBLIC' ELSE r::regrole::text END,
               ', ' ORDER BY r)
        INTO roles
        FROM unnest(pol.polroles) AS r;

      EXECUTE format(
        'CREATE POLICY %I ON %s AS %s FOR %s TO %s%s%s',
        pol.polname,
        part,
        CASE WHEN pol.polpermissive THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END,
        CASE pol.polcmd
          WHEN 'r' THEN 'SELECT'
          WHEN 'a' THEN 'INSERT'
          WHEN 'w' THEN 'UPDATE'
          WHEN 'd' THEN 'DELETE'
          ELSE 'ALL'
        END,
        roles,
        CASE WHEN pol.qual   IS NULL THEN '' ELSE format(' USING (%s)', pol.qual) END,
        CASE WHEN pol.checks IS NULL THEN '' ELSE format(' WITH CHECK (%s)', pol.checks) END
      );
    END LOOP;

    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

COMMENT ON FUNCTION app_secure_partitions(regclass) IS
  'Enables and forces row level security on every partition of the table, and gives each a copy of its parent''s policies. Idempotent. Returns the number of partitions.';

-- Only the owner can alter these tables, so nobody else has a use for it.
REVOKE ALL ON FUNCTION app_secure_partitions(regclass) FROM PUBLIC;

-- ----------------------------------------------- partitions made from now on

-- Same bodies as 0003 and 0010, and the call once a month is created. Only
-- then: for a month already there they still change nothing, so whoever may
-- call them today (0010 grants attendance's to campus_os_app) still can.

CREATE OR REPLACE FUNCTION audit_event_ensure_partition(month date) RETURNS text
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
    PERFORM app_secure_partitions('audit_event');
  END IF;
  RETURN name;
END;
$$;

CREATE OR REPLACE FUNCTION attendance_mark_ensure_partition(month date) RETURNS text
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
    PERFORM app_secure_partitions('attendance_mark');
  END IF;
  RETURN name;
END;
$$;

-- ------------------------------------------------- the partitions there now

SELECT app_secure_partitions('audit_event');
SELECT app_secure_partitions('attendance_mark');
