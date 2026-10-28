-- Drivers and attendants reach their own route, and nothing else. S4-TRA-01.
--
-- The transport module has been in the catalogue since 0005 (the handoff's
-- matrix: class teacher R, accounts R, transport W, principal W, and the
-- inferred parent R). What it lacked is a way to say "the route this person
-- crews". A driver's grant with no scope falls back to its campus, which for
-- transport is every route's manifest at that campus: where every child on
-- every bus gets on and off. That is the leak this file exists to close.
--
-- 1. A grant may be narrowed to the routes its holder crews.
--
--   {"own_route": true}   the routes on which this user's staff record is the
--                         driver or the attendant (transport_crew, 0148)
--
-- Like own_children and own_record, the reach is not the key's - being on a
-- route's crew is a fact transport_route records - so the key's job is the
-- narrowing: it stops the grant falling back to its branch. Every other
-- module reads a scope with only own_route in it as reaching no student.
--
-- 2. A preset role for the crew: transport_crew, transport W.
--
-- W because the attendant's device records boardings. The grant is what
-- holds it to the crew's own route: the role is meant to be granted with
-- {"own_route": true}. Building routes and assigning pupils need a grant
-- that reaches the campus whole, which an own_route grant never does.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Replaces role_grant_scope_shape with one that also accepts own_route.
--     Every existing scope is still valid; nothing is rewritten.
--   * Adds the transport_crew system role to every school that has the
--     preset transport role, with transport W. A school that already has a
--     role with that key keeps it as it is.

-- ------------------------------------------------------------- own_route

ALTER TABLE role_grant DROP CONSTRAINT role_grant_scope_shape;

ALTER TABLE role_grant ADD CONSTRAINT role_grant_scope_shape CHECK (
  scope IS NULL OR (
    jsonb_typeof(scope) = 'object'

    -- Unknown keys are still refused, for 0007's reason: scope only ever
    -- narrows, so a key nobody reads widens the grant to its branch. The
    -- keys are 0051's plus own_route.
    AND (scope - 'class_ids' - 'own_sections' - 'own_children' - 'subject_ids'
               - 'own_record' - 'own_route') = '{}'::jsonb

    AND (NOT scope ? 'class_ids' OR jsonb_typeof(scope -> 'class_ids') = 'array')
    AND (NOT scope ? 'own_sections' OR jsonb_typeof(scope -> 'own_sections') = 'boolean')
    AND (NOT scope ? 'own_children' OR jsonb_typeof(scope -> 'own_children') = 'boolean')
    AND (NOT scope ? 'subject_ids' OR jsonb_typeof(scope -> 'subject_ids') = 'array')
    AND (NOT scope ? 'own_record' OR jsonb_typeof(scope -> 'own_record') = 'boolean')
    AND (NOT scope ? 'own_route' OR jsonb_typeof(scope -> 'own_route') = 'boolean')

    AND scope <> '{}'::jsonb
  )
);

COMMENT ON COLUMN role_grant.scope IS
  'Narrows a grant below its branch. {"own_sections":true}, {"class_ids":[…]}, {"own_children":true} '
  'for a guardian, {"own_record":true} for a pupil, {"own_route":true} for a driver or attendant, '
  'and/or {"subject_ids":[…]} (a department, for exams). NULL means the whole branch.';

-- ---------------------------------------------------------- transport_crew

-- 0107's pattern: FORCE off for this transaction, back on at the end.
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role (tenant_id, key, name, is_system)
SELECT r.tenant_id, 'transport_crew', 'Driver / attendant', true
  FROM role r
 WHERE r.key = 'transport' AND r.is_system
ON CONFLICT DO NOTHING;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'transport', 'W'
  FROM role r
 WHERE r.key = 'transport_crew' AND r.is_system
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
