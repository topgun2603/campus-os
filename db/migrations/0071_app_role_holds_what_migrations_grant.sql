-- The app role holds exactly what the migrations grant. S1-DAT-11.
--
-- docker/postgres/init/01-roles.sql and the migrator's bootstrap both ran
-- ALTER DEFAULT PRIVILEGES, handing campus_os_app SELECT, INSERT, UPDATE and
-- DELETE on every table the owner created afterwards - so on every real
-- database (a laptop's campus_os, the dev RDS instance) each table arrived
-- with all four, and the migration's own GRANT only ever added to them. The
-- comments in those migrations said "SELECT and INSERT only"; the catalogue
-- said otherwise. The test databases are created bare, with no default
-- privileges, so no test could see it.
--
-- What it handed out, measured by migrating one database with the old
-- defaults and one without (db/test/grants.test.mjs does the same):
--
--   * UPDATE and DELETE on audit_event, approval_request's DELETE, and
--     INSERT, UPDATE and DELETE on admission_stage_event - the records
--     whose whole point is that the application cannot rewrite them. Only
--     audit_event's append-only trigger stood in the way.
--   * DELETE on the ledger (journal_entry, journal_line), on payment,
--     settlement, payslip and the rest listed below.
--   * Every privilege on every partition of audit_event and attendance_mark.
--     A partition is a table of its own, and row level security is set on the
--     parent only: SELECT * FROM audit_event_2026_10 as campus_os_app read
--     every school's audit trail, and the attendance partitions every
--     school's attendance, policy or no policy. Reached through the parent,
--     as the API does, the parent's policies apply; reached directly, nothing.
--   * Every privilege on schema_migration, the migrator's own ledger.
--
-- The source is fixed in the same pull request (neither init nor bootstrap
-- sets default privileges now), so a table created after this file starts
-- with exactly what its migration grants. This file repairs a database that
-- was prepared the old way, and does nothing to one that was not.
--
-- A migration numbered below this one but merged after it runs before it on
-- a database that is behind, and a table it creates collects the defaults
-- too. db/test/grants.test.mjs fails on that; the fix is to renumber the new
-- file above 0071, which is allowed because nothing has applied it yet.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Removes every default privilege granting anything to campus_os_app or
--     campus_os_ai, whoever set it.
--   * Revokes everything from both roles on every partition and on
--     schema_migration. The API reaches partitions through their parents,
--     whose grants are untouched.
--   * Revokes the privileges listed below, which no migration grants. Every
--     grant a migration does make is left exactly as it is.
--
-- On a database prepared without default privileges every statement here is
-- a no-op.

-- --------------------------------------------------- default privileges

DO $$
DECLARE
  d record;
BEGIN
  FOR d IN
    SELECT DISTINCT a.defaclrole::regrole AS owner, a.defaclnamespace, a.defaclobjtype
      FROM pg_default_acl a
      CROSS JOIN LATERAL aclexplode(a.defaclacl) x
     WHERE x.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('campus_os_app', 'campus_os_ai'))
  LOOP
    EXECUTE format(
      'ALTER DEFAULT PRIVILEGES FOR ROLE %s %s REVOKE ALL ON %s FROM campus_os_app, campus_os_ai',
      d.owner,
      CASE WHEN d.defaclnamespace = 0 THEN ''
           ELSE 'IN SCHEMA ' || d.defaclnamespace::regnamespace::text END,
      CASE d.defaclobjtype
        WHEN 'r' THEN 'TABLES'
        WHEN 'S' THEN 'SEQUENCES'
        WHEN 'f' THEN 'FUNCTIONS'
        WHEN 'T' THEN 'TYPES'
        WHEN 'n' THEN 'SCHEMAS'
      END
    );
  END LOOP;
END
$$;

-- ----------------------------------------------------------- partitions

-- Found rather than listed: 0003 and 0010 name partitions after the month the
-- migration ran in, so no two databases have the same set.
DO $$
DECLARE
  p regclass;
BEGIN
  FOR p IN
    SELECT c.oid::regclass
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relispartition AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('REVOKE ALL ON %s FROM campus_os_app, campus_os_ai', p);
  END LOOP;
END
$$;

-- -------------------------------------------------------- the migrator's

REVOKE ALL ON schema_migration FROM campus_os_app, campus_os_ai;

-- ------------------------------------------- what no migration ever granted

-- Read-only to the API: reference rows a migration writes, and the stage
-- history 0013's trigger writes as the owner.
REVOKE INSERT, UPDATE, DELETE ON admission_stage       FROM campus_os_app;
REVOKE INSERT, UPDATE, DELETE ON admission_stage_event FROM campus_os_app;
REVOKE INSERT, UPDATE, DELETE ON admission_transition  FROM campus_os_app;
REVOKE INSERT, UPDATE, DELETE ON consent_text          FROM campus_os_app;

-- Append-only.
REVOKE UPDATE, DELETE ON audit_event         FROM campus_os_app;
REVOKE UPDATE, DELETE ON chat_message_report FROM campus_os_app;

-- No migration grants DELETE on any of these, and the API deletes none of them.
REVOKE DELETE ON approval_request    FROM campus_os_app;
REVOKE DELETE ON attendance_mark     FROM campus_os_app;
REVOKE DELETE ON auth_session        FROM campus_os_app;
REVOKE DELETE ON certificate         FROM campus_os_app;
REVOKE DELETE ON certificate_series  FROM campus_os_app;
REVOKE DELETE ON chat_channel        FROM campus_os_app;
REVOKE DELETE ON chat_channel_member FROM campus_os_app;
REVOKE DELETE ON chat_message        FROM campus_os_app;
REVOKE DELETE ON consent_record      FROM campus_os_app;
REVOKE DELETE ON content_progress    FROM campus_os_app;
REVOKE DELETE ON course_enrolment    FROM campus_os_app;
REVOKE DELETE ON course_entitlement  FROM campus_os_app;
REVOKE DELETE ON course_listing      FROM campus_os_app;
REVOKE DELETE ON course_order        FROM campus_os_app;
REVOKE DELETE ON exam_mark_sheet     FROM campus_os_app;
REVOKE DELETE ON family              FROM campus_os_app;
REVOKE DELETE ON family_school_link  FROM campus_os_app;
REVOKE DELETE ON grading_scale       FROM campus_os_app;
REVOKE DELETE ON guardian_link       FROM campus_os_app;
REVOKE DELETE ON guardian_link_code  FROM campus_os_app;
REVOKE DELETE ON impersonation_grant FROM campus_os_app;
REVOKE DELETE ON invoice_series      FROM campus_os_app;
REVOKE DELETE ON journal_entry       FROM campus_os_app;
REVOKE DELETE ON journal_line        FROM campus_os_app;
REVOKE DELETE ON mandate_debit       FROM campus_os_app;
REVOKE DELETE ON otp_challenge       FROM campus_os_app;
REVOKE DELETE ON payment             FROM campus_os_app;
REVOKE DELETE ON payment_mandate     FROM campus_os_app;
REVOKE DELETE ON payout_account      FROM campus_os_app;
REVOKE DELETE ON payroll_run         FROM campus_os_app;
REVOKE DELETE ON payslip             FROM campus_os_app;
REVOKE DELETE ON payslip_line        FROM campus_os_app;
REVOKE DELETE ON settlement          FROM campus_os_app;
REVOKE DELETE ON sms_message         FROM campus_os_app;
REVOKE DELETE ON substitution        FROM campus_os_app;

-- Tables and sequences that 0039-0068 created after this file's branch was
-- cut, so the lists above could not name them. Same rule: no migration grants
-- the API these, and it uses none of them.
REVOKE DELETE ON chat_attachment       FROM campus_os_app;
REVOKE DELETE ON chat_message_reaction FROM campus_os_app;
REVOKE DELETE ON learning_day          FROM campus_os_app;
REVOKE DELETE ON timetable_proposal    FROM campus_os_app;
REVOKE UPDATE, DELETE ON chat_message_edit    FROM campus_os_app;
REVOKE UPDATE, DELETE ON sync_tombstone       FROM campus_os_app;
REVOKE UPDATE, DELETE ON video_webhook_event  FROM campus_os_app;
REVOKE SELECT ON SEQUENCE chat_change_seq, sync_change_seq FROM campus_os_app;
