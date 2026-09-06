-- Widening what role_grant.scope may say, and narrowing what it may get away
-- with saying.
--
-- 0005 added the column with a shape borrowed from the handoff, `class_ids`.
-- That covers "this class teacher, these classes" but not the case the seed
-- and every school actually has: the sections a person is class teacher OF,
-- which changes when the timetable changes and should not need every grant
-- rewritten when it does.
--
--   {"own_sections": true}          the sections where this user is the class teacher
--   {"class_ids": ["…", "…"]}       named classes, whoever teaches them
--   {"own_children": true}          the students this user is a guardian of
--
-- own_children is what a parent's grant carries. Without it the grant has no
-- scope, and no scope means the whole branch - so every parent at a campus
-- would reach every child at it. The narrowing has to be said out loud,
-- because the default is deliberately the wider one for staff.
--
-- Both may appear together; a grant with neither reaches its whole branch, and
-- a grant with no branch reaches the whole school.

ALTER TABLE role_grant DROP CONSTRAINT role_grant_scope_shape;

ALTER TABLE role_grant ADD CONSTRAINT role_grant_scope_shape CHECK (
  scope IS NULL OR (
    jsonb_typeof(scope) = 'object'

    -- Unknown keys are refused, and this is the important half.
    --
    -- Scope only ever NARROWS. A key nobody reads is therefore not a harmless
    -- typo: `{"own_section": true}` - singular - would be ignored, the grant
    -- would fall back to its branch, and a class teacher meant to see one
    -- section would silently see the entire campus. Subqueries are not allowed
    -- in a CHECK, so the known keys are subtracted and what remains must be
    -- nothing.
    AND (scope - 'class_ids' - 'own_sections' - 'own_children') = '{}'::jsonb

    AND (NOT scope ? 'class_ids' OR jsonb_typeof(scope -> 'class_ids') = 'array')
    AND (NOT scope ? 'own_sections' OR jsonb_typeof(scope -> 'own_sections') = 'boolean')
    AND (NOT scope ? 'own_children' OR jsonb_typeof(scope -> 'own_children') = 'boolean')

    -- An empty object says nothing while looking like it says something.
    AND scope <> '{}'::jsonb
  )
);

COMMENT ON COLUMN role_grant.scope IS
  'Narrows a grant below its branch. {"own_sections":true} and/or {"class_ids":[…]}. NULL means the whole branch.';
