-- The events module in the permission catalogue. S4-API-04.
--
-- The handoff's screen map has "Events & calendar - month grid, publish to
-- apps" and its matrix has no row for it. The calendar's holidays ride on
-- attendance (S3-API-34), because their one effect is whether a register is
-- owed. An event is a different act: telling a class, a section or a campus
-- that something is happening. It is a cell of its own (authz/default-matrix.json,
-- $events_note): R reads events, W writes and publishes them for the audience
-- the grant reaches and cancels them; A means the same, held by the principal.
--
-- Presets: the principal holds A; the head of department and the class
-- teacher hold W, and a class teacher's grant narrows to their sections, so
-- they can publish to their own section and not to the campus. Parents and
-- pupils hold R, scoped to their own children and their own record, which is
-- what lets their phones sync the events that concern them.
--
-- Existing schools: the module is added to the plan where the school already
-- has student records (every school), and the cells are written for roles
-- that carry the preset keys. A school that renamed or removed a role keeps
-- what it chose - ON CONFLICT leaves an existing cell alone.

UPDATE tenant
   SET modules_enabled = modules_enabled || '["events"]'::jsonb
 WHERE modules_enabled ? 'student_records'
   AND NOT modules_enabled ? 'events';

-- 0073's pattern: FORCE off for this transaction, back on at the end.
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'events',
       CASE r.key
         WHEN 'principal' THEN 'A'
         WHEN 'hod' THEN 'W'
         WHEN 'class_teacher' THEN 'W'
         ELSE 'R'
       END
  FROM role r
 WHERE r.key IN ('principal', 'hod', 'class_teacher', 'parent', 'pupil')
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
