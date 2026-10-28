-- The consent module in the permission catalogue. S4-API-06.
--
-- The handoff's matrix has ten modules and none covers the consent evidence
-- ADR-0018 asks the platform to hold. It is a module of its own rather than a
-- corner of student_records because the two differ in who should hold them:
-- a transport or accounts role reads the roll and has no business recording,
-- or reading, what a guardian agreed to.
--
--   consent  R reads a pupil's consent state and history, and which pupils
--            have none on record for a purpose (the gap list); W records a
--            guardian's consent and its withdrawal.
--
-- Presets: principal W; hod and class_teacher R, so the teacher who scans a
-- class's answer sheets can see whose may be read by AI - their grant's own
-- scope keeps them to their own sections. Parents and pupils hold nothing: the
-- handoff has no parent view of consent. A school that gives a guardian R gets
-- their own children's and nobody else's, because the guardian's grant is
-- scoped to own_children.
--
-- Existing schools: added to the plan where the school already has student
-- records, and the cells written for roles that carry the preset keys. A
-- school that renamed or removed a role keeps what it chose - ON CONFLICT
-- leaves an existing cell alone.

UPDATE tenant
   SET modules_enabled = modules_enabled || '["consent"]'::jsonb
 WHERE modules_enabled ? 'student_records'
   AND NOT modules_enabled ? 'consent';

-- A plan (0128) lists its modules explicitly, so one written before this file
-- would close consent for every school on it. Consent evidence is how a school
-- shows it may have its pupils' data processed at all, so every plan that
-- sells student records carries it.
ALTER TABLE plan NO FORCE ROW LEVEL SECURITY;
UPDATE plan
   SET modules = modules || '["consent"]'::jsonb
 WHERE modules ? 'student_records'
   AND NOT modules ? 'consent';
ALTER TABLE plan FORCE ROW LEVEL SECURITY;

-- 0107's pattern: FORCE off for this transaction, back on at the end.
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'consent', CASE r.key WHEN 'principal' THEN 'W' ELSE 'R' END
  FROM role r
 WHERE r.key IN ('principal', 'hod', 'class_teacher')
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
