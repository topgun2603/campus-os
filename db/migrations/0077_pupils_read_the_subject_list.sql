-- Pupils read the school's subject list. S3-API-42.
--
-- Found by real-device QA: the learning app's library builds its subject
-- filters from GET /v1/academic and a pupil got 403, so the chips were missing.
-- The route needs student_records R, which the parent preset has always held
-- and the pupil preset (S3-API-15) did not.
--
-- Permissions are rows, so the change is a cell: student_records R on the
-- pupil preset, in authz/default-matrix.json. Whose records is the grant's row
-- scope, {"own_record": true} (0051): the one student whose login this is. The
-- academic route narrows a pupil further, to their own campus and to the
-- subjects (no classes, sections or head-counts).
--
-- As 0066 did for exams_grading, this writes the one cell exactly as
-- authz:sync would, so existing schools have it without waiting for a sync:
--   * only the preset pupil role, found by its key;
--   * ON CONFLICT DO NOTHING, so a school that already chose keeps its choice
--     (and a school that removes the cell is the only thing a later sync
--     would put back);
--   * nothing else changes for anybody.

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'student_records', 'R'
  FROM role r
 WHERE r.key = 'pupil'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
