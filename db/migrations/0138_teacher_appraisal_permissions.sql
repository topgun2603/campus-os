-- The appraisal module in the permission catalogue. S4-API-08.
--
-- The structure document lists "Teacher Appraisal & Performance"; the
-- handoff's matrix has no row for it. Appraisals are sensitive HR data, so
-- the module is its own cell and is not borrowed from staff_hr_payroll:
--
--   R  a teacher reads their own appraisal, writes their self-review and
--      acknowledges a finalised one. Nothing about anybody else.
--   W  an appraiser: reads the appraisals they are named on, and scores the
--      five competencies of those. Never their own.
--   A  the appraiser chain above that: opens cycles, names the appraiser,
--      reads every appraisal at the campuses the grant reaches whole, and
--      finalises.
--
-- Presets: principal A, hod W, class_teacher R. A school clones and tightens.
--
-- Existing schools: added to the plan where the school already has staff
-- records, and the cells written for roles that carry the preset keys.
-- ON CONFLICT leaves a cell a school already chose alone.

UPDATE tenant
   SET modules_enabled = modules_enabled || '["appraisal"]'::jsonb
 WHERE modules_enabled ? 'staff_hr_payroll'
   AND NOT modules_enabled ? 'appraisal';

-- 0107's pattern: FORCE off for this transaction, back on at the end.
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'appraisal',
       CASE r.key WHEN 'principal' THEN 'A' WHEN 'hod' THEN 'W' ELSE 'R' END
  FROM role r
 WHERE r.key IN ('principal', 'hod', 'class_teacher')
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE  ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE  ROW LEVEL SECURITY;
