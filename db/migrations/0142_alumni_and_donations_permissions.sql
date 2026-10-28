-- The alumni and donations modules in the permission catalogue. S4-API-10.
--
-- The handoff's matrix has ten modules and none covers "Alumni & donations".
-- It is two cells because the halves are different kinds of thing:
--
--   alumni     the opt-in register and what alumni give back (talks,
--              mentoring, internships, content). Personal data, not money.
--              R reads the register and the give-back; W records an
--              alumnus who opted in, their contact consent and its
--              withdrawal, an opt-out, and a give-back.
--              Presets: principal W, hod R.
--
--   donations  campaigns, donations, 80G receipts and the Form 10BD export.
--              Money: it is one of MONEY_MODULES, so every route on it needs
--              a grant with no scope, and a parent - whose grants are
--              narrowed to their own children - reaches none of it.
--              R reads campaigns, donations and receipts; W records a
--              donation received by hand, opens an online one and adds a
--              campaign; A refunds a donation (cancelling its receipt with a
--              note), closes a campaign and records the school's 80G
--              registration. Presets: principal A, accounts W.
--
-- A donor's PAN is not a third cell. It is shown whole only to a caller who
-- also holds invoicing_payments R through a grant with no scope - the
-- school's finance permission, which accounts and the principal hold and a
-- school-authored "alumni office" role need not. Everyone else sees it
-- masked, and so does every receipt.
--
-- Existing schools: added to the plan where the school already has student
-- records (alumni) or invoicing (donations), and the cells written for roles
-- that carry the preset keys. ON CONFLICT leaves a cell a school chose alone.

UPDATE tenant
   SET modules_enabled = modules_enabled || '["alumni"]'::jsonb
 WHERE modules_enabled ? 'student_records'
   AND NOT modules_enabled ? 'alumni';

UPDATE tenant
   SET modules_enabled = modules_enabled || '["donations"]'::jsonb
 WHERE modules_enabled ? 'invoicing_payments'
   AND NOT modules_enabled ? 'donations';

-- A plan (0128) lists its modules explicitly; one written before this file
-- would close both for every school on it. As 0134 did for consent.
ALTER TABLE plan NO FORCE ROW LEVEL SECURITY;
UPDATE plan
   SET modules = modules || '["alumni"]'::jsonb
 WHERE modules ? 'student_records'
   AND NOT modules ? 'alumni';
UPDATE plan
   SET modules = modules || '["donations"]'::jsonb
 WHERE modules ? 'invoicing_payments'
   AND NOT modules ? 'donations';
ALTER TABLE plan FORCE ROW LEVEL SECURITY;

-- 0107's pattern: FORCE off for this transaction, back on at the end.
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'alumni', CASE r.key WHEN 'principal' THEN 'W' ELSE 'R' END
  FROM role r
 WHERE r.key IN ('principal', 'hod')
ON CONFLICT (role_id, module) DO NOTHING;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'donations', CASE r.key WHEN 'principal' THEN 'A' ELSE 'W' END
  FROM role r
 WHERE r.key IN ('principal', 'accounts')
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
