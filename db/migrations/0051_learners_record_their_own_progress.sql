-- Learners record their own progress. S3-API-15.
--
-- Two changes, both about who may write a child's progress through a lesson.
--
-- 1. A grant may be narrowed to the holder's own student record.
--
--   {"own_record": true}      the student whose login this is (student.user_id)
--
-- 0044 gave a pupil a login - student.user_id - so that chat could prove a seat
-- was the child's. Nothing let that login reach anything: a pupil's grant
-- with no scope would fall back to its branch, which for a pupil is every
-- child on the campus, and the keys 0007 and 0038 allow describe a teacher's
-- sections, a department's subjects or a guardian's children - never the
-- child themselves. own_record is the pupil's equivalent of own_children: it
-- reaches the one record whose user_id is the holder's, and by being written
-- it stops the grant falling back to its branch. As with own_children, the reach itself is not the key's - being the
-- child is a fact the student row records, and ScopeService reads it from
-- there - so the key's job is the narrowing.
--
-- 2. learning_progress follows smart_lms wherever a school's plan lists it.
--
-- Recording progress is split out of smart_lms into a module of its own, in
-- authz/default-matrix.json, because one cell cannot both let a family record
-- that a lesson was watched and refuse them writing the library: W on
-- smart_lms authors content, edits playlists and moderates chat. See the
-- matrix and docs/design/README.md for the reasoning and the deviation from
-- the handoff's ten modules.
--
-- A school whose modules_enabled is NULL has every module and needs nothing.
-- A school with an explicit list that includes smart_lms bought the LMS when
-- progress was part of it, so it gets learning_progress too; otherwise the
-- day this lands every progress write at that school - staff included - would
-- start failing closed. A list without smart_lms is left alone: a school
-- without the LMS has no lessons to record progress against. The open
-- learning tenant (0042) has '[]' and is untouched.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Replaces role_grant_scope_shape with one that also accepts own_record.
--     Every existing scope is still valid; nothing is rewritten.
--   * Appends "learning_progress" to modules_enabled where it lists
--     smart_lms. No such school exists in a seeded database, where
--     modules_enabled is NULL.

-- ------------------------------------------------------------ own_record

ALTER TABLE role_grant DROP CONSTRAINT role_grant_scope_shape;

ALTER TABLE role_grant ADD CONSTRAINT role_grant_scope_shape CHECK (
  scope IS NULL OR (
    jsonb_typeof(scope) = 'object'

    -- Unknown keys are still refused, for 0007's reason: scope only ever
    -- narrows, so a key nobody reads widens the grant to its branch. The
    -- keys are 0038's - subject_ids included - plus own_record.
    AND (scope - 'class_ids' - 'own_sections' - 'own_children' - 'subject_ids'
               - 'own_record') = '{}'::jsonb

    AND (NOT scope ? 'class_ids' OR jsonb_typeof(scope -> 'class_ids') = 'array')
    AND (NOT scope ? 'own_sections' OR jsonb_typeof(scope -> 'own_sections') = 'boolean')
    AND (NOT scope ? 'own_children' OR jsonb_typeof(scope -> 'own_children') = 'boolean')
    AND (NOT scope ? 'subject_ids' OR jsonb_typeof(scope -> 'subject_ids') = 'array')
    AND (NOT scope ? 'own_record' OR jsonb_typeof(scope -> 'own_record') = 'boolean')

    AND scope <> '{}'::jsonb
  )
);

COMMENT ON COLUMN role_grant.scope IS
  'Narrows a grant below its branch. {"own_sections":true}, {"class_ids":[…]}, {"own_children":true} '
  'for a guardian, {"own_record":true} for a pupil, and/or {"subject_ids":[…]} (a department, for '
  'exams). NULL means the whole branch.';

-- ------------------------------------------------------ learning_progress

UPDATE tenant
   SET modules_enabled = modules_enabled || '["learning_progress"]'::jsonb
 WHERE modules_enabled ? 'smart_lms'
   AND NOT modules_enabled ? 'learning_progress';
