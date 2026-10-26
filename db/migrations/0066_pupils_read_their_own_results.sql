-- Pupils read their own results. S3-API-31.
--
-- Found by S3-MOB-07: the student app's results screen and the grading scale
-- beside it answered 403, because the pupil preset (S3-API-15) held no
-- exams_grading cell. The parent preset has held exams_grading R since the
-- matrix was first written; a child with a login of their own reading their
-- own published marks is the same screen, about the same child.
--
-- Permissions are rows, so the change is a cell: exams_grading R on the pupil
-- preset, in authz/default-matrix.json. Whose results is not the cell's
-- business. It is the grant's row scope, which for a pupil is
-- {"own_record": true} (0051): the one student whose login this is
-- (student.user_id), and nobody else - not a classmate, not a sibling. The
-- results route asks the student rule for the child named in the request, and
-- that rule already answers own_record; the mark sheet, a paper's questions
-- and the question bank are reached by teaching or signing off a paper, which
-- no pupil does, and they stay refused.
--
-- WHY THIS FILE WRITES A CELL WHEN 0051 AND 0057 DID NOT. Those two moved
-- an existing permission into a new module and had to keep schools whose plan
-- lists modules working; the cells reached existing schools through
-- authz:sync, which brings every preset in line with the file. This item adds
-- a cell and touches no plan - exams_grading is one of the handoff's ten - and
-- asks for existing schools to have it without waiting for somebody to run the
-- sync. So this writes the one cell, exactly as authz:sync would write it
-- (same role key, same module, same level, no field mask), and nothing else:
--
--   * Only the preset pupil role, found the way the sync finds a preset: by
--     its key. A role a school authored itself under another key holds no
--     exams_grading until the school grants it - that fails closed.
--   * Never over a cell the school already wrote. ON CONFLICT DO NOTHING: a
--     school that has already decided what its pupils hold on exams keeps its
--     decision. The owner's question - "should each school choose?" - is
--     answered yes by role_permission being the school's own: a school that
--     does not want its pupils reading results removes the cell, and a later
--     sync is the only thing that would put it back, as for any preset.
--   * Only where the school has the module. A school whose plan does not list
--     exams_grading is refused by app_tenant_has_module whatever its cells
--     say; the cell is written anyway, so it is already there the day the
--     school buys the module, exactly as the sync would leave it.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Inserts one role_permission row per school that has a 'pupil' role
--     without an exams_grading cell. A seeded database has one such school.
--   * Pupils with a login and a grant can read their own published results
--     and the school's grading scales. Nothing else changes for anybody.

/*
 * FORCE ROW LEVEL SECURITY subjects the owner to policies that name only
 * ai_school_app, so on a managed database whose master user is not a
 * superuser the insert below would see no roles and write nothing. 0037's
 * pattern: FORCE off for this transaction, back on at the end; ALTER TABLE
 * holds its lock until commit. ENABLE is never touched.
 */
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'exams_grading', 'R'
  FROM role r
 WHERE r.key = 'pupil'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
