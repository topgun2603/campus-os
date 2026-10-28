-- The group_benchmarking module in the permission catalogue. S4-API-12.
--
-- The handoff's screen map has a "Group / franchise" role, scoped to "one
-- tenant, all branches", whose first screen is Benchmarking: "metric switch,
-- per-branch comparison". Its permission matrix has no row for it. It is a
-- module of its own rather than a corner of student_records or
-- invoicing_payments because what it shows is neither: a campus's attendance
-- rate, fee collection rate and marks average, as aggregates, never a pupil's
-- row. A trust's director should be able to compare campuses without being
-- able to open a single child's record or bill, and a cell borrowed from
-- either module would hand them that too.
--
--   group_benchmarking  R  compares the campuses the grant reaches whole.
--
-- R is the only level: nothing here writes. Which campuses is the grant's
-- branch scope - a grant with no branch reaches every campus of the school,
-- a grant naming one reaches that one - and a grant narrowed to sections or
-- classes reaches no campus whole, so it compares none. There is no SECURITY
-- DEFINER and no view behind it: the API reads under row level security, as
-- the caller's school, and never across schools.
--
-- Preset: principal R. A principal holding the school-wide grant is the head
-- of the group in a single-tenant trust; one holding a branch grant sees only
-- their own campus. A school authors a "group director" role by cloning and
-- adding the cell - no code names a role.
--
-- Existing schools: added to the plan where the school already has student
-- records, and the cell written for roles carrying the principal key. A school
-- that removed or renamed the role keeps what it chose - ON CONFLICT leaves an
-- existing cell alone.

UPDATE tenant
   SET modules_enabled = modules_enabled || '["group_benchmarking"]'::jsonb
 WHERE modules_enabled ? 'student_records'
   AND NOT modules_enabled ? 'group_benchmarking';

-- A plan (0128) lists its modules explicitly, so one written before this file
-- would close benchmarking for every school on it. The platform can take it
-- off a plan like any other module.
ALTER TABLE plan NO FORCE ROW LEVEL SECURITY;
UPDATE plan
   SET modules = modules || '["group_benchmarking"]'::jsonb
 WHERE modules ? 'student_records'
   AND NOT modules ? 'group_benchmarking';
ALTER TABLE plan FORCE ROW LEVEL SECURITY;

-- 0107's pattern: FORCE off for this transaction, back on at the end.
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'group_benchmarking', 'R'
  FROM role r
 WHERE r.key = 'principal'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
