-- The group_finance module in the permission catalogue. S4-GRP-02.
--
-- The handoff's screen map gives the Group / franchise role ("one tenant, all
-- branches") a second screen after Benchmarking: "Consolidated finance -
-- billed vs collected per branch, group P&L", at /group/finance. Its
-- permission matrix has no row for it. It is a module of its own rather than
-- a corner of invoicing_payments because what it shows is neither a family's
-- bill nor a payment: a campus's income, expenses, net and receivables by
-- month, as totals. A trust's director should be able to read the group's
-- P&L without being able to open one family's statement, and the bursar of
-- one campus should be able to keep the fee screens without reading every
-- other campus's books.
--
--   group_finance  R  per campus and consolidated, by month, for the
--                     campuses the grant reaches whole. CSV export.
--
-- R is the only level: nothing here writes. It is a money module, so a route
-- on it counts only a grant with no section or class scope - a grant naming
-- one campus reaches that campus, a grant naming none reaches every campus of
-- this school, and a parent's grant reaches nothing. There is no SECURITY
-- DEFINER and no view behind it: the API reads under row level security, as
-- the caller's school, and never across schools.
--
-- Preset: principal R. A school authors a "group director" role by cloning
-- and adding the cell - no code names a role.
--
-- Existing schools: added to the plan where the school already bills fees
-- (invoicing_payments), and the cell written for roles carrying the principal
-- key. A school that removed or renamed the role keeps what it chose - ON
-- CONFLICT leaves an existing cell alone.

-- 0107's pattern: FORCE off for this transaction, back on at the end.
ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

UPDATE tenant
   SET modules_enabled = modules_enabled || '["group_finance"]'::jsonb
 WHERE kind = 'school'
   AND modules_enabled ? 'invoicing_payments'
   AND NOT modules_enabled ? 'group_finance';

-- A plan (0128) lists its modules explicitly, so one written before this file
-- would close the group P&L for every school on it. The platform can take it
-- off a plan like any other module.
ALTER TABLE plan NO FORCE ROW LEVEL SECURITY;
UPDATE plan
   SET modules = modules || '["group_finance"]'::jsonb
 WHERE modules ? 'invoicing_payments'
   AND NOT modules ? 'group_finance';
ALTER TABLE plan FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'group_finance', 'R'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'school'
 WHERE r.key = 'principal'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
