-- The hostel and facilities modules in the permission catalogue. S4-API-05.
--
-- The handoff's matrix has ten modules and none covers "Facilities & hostel".
-- It is split in two on purpose, because the two halves differ in how
-- dangerous they are to show:
--
--   hostel      who sleeps in which bed. Child-safety data. R reads the bed
--               grid and allotments, W builds blocks, rooms and beds and
--               allots and vacates. Presets: principal A only; a school clones
--               a warden role. Parents, pupils and teachers hold nothing.
--
--   facilities  maintenance jobs and bookable spaces, which name no child. R
--               reads, W raises a job or books a space, A assigns and closes
--               jobs and manages spaces. Presets: principal A, hod and
--               class_teacher W (a teacher reports a broken projector).
--
-- A plumber or an estates manager can therefore hold facilities without ever
-- seeing a pupil's name beside a bed.
--
-- Existing schools: added to the plan where the school already has student
-- records, and the cells written for roles that carry the preset keys. A
-- school that renamed or removed a role keeps what it chose - ON CONFLICT
-- leaves an existing cell alone.

UPDATE tenant
   SET modules_enabled = modules_enabled || '["hostel"]'::jsonb
 WHERE modules_enabled ? 'student_records'
   AND NOT modules_enabled ? 'hostel';

UPDATE tenant
   SET modules_enabled = modules_enabled || '["facilities"]'::jsonb
 WHERE modules_enabled ? 'student_records'
   AND NOT modules_enabled ? 'facilities';

-- 0107's pattern: FORCE off for this transaction, back on at the end.
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'hostel', 'A'
  FROM role r
 WHERE r.key = 'principal'
ON CONFLICT (role_id, module) DO NOTHING;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'facilities', CASE r.key WHEN 'principal' THEN 'A' ELSE 'W' END
  FROM role r
 WHERE r.key IN ('principal', 'hod', 'class_teacher')
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
