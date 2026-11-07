-- The library module in the permission catalogue. S4-API-01.
--
-- The handoff's matrix has ten modules and none is the library; the prototype
-- files "Library & inventory" under no heading at all. It is a cell of its own
-- (authz/default-matrix.json, $library_note): R searches the catalogue and
-- reads loans, W issues, returns and records stock, A also waives a fine. A
-- school clones the preset into a librarian role and tightens it; nothing in
-- the code names a role.
--
-- Presets: the principal holds A, the head of department and the class
-- teacher hold R. Parents and pupils hold nothing: borrowing from the app is
-- not built, and a child's own loans are not a thing to search.
--
-- Existing schools: the module is added to the plan where the school already
-- has student records (every school), and the cells are written for roles
-- that carry the preset keys. A school that renamed or removed a role keeps
-- what it chose - ON CONFLICT leaves an existing cell alone.

UPDATE tenant
   SET modules_enabled = modules_enabled || '["library"]'::jsonb
 WHERE modules_enabled ? 'student_records'
   AND NOT modules_enabled ? 'library';

/*
 * FORCE ROW LEVEL SECURITY subjects the owner to policies that name only
 * campus_os_app, so on a managed database the insert below would see no
 * roles. 0073's pattern: FORCE off for this transaction, back on at the end.
 */
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'library',
       CASE r.key WHEN 'principal' THEN 'A' ELSE 'R' END
  FROM role r
 WHERE r.key IN ('principal', 'hod', 'class_teacher')
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
