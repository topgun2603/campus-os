-- Pupils read their own attendance and their class comparisons. S3-API-44.
--
-- Owner question D37, default yes. The student app's 'today' screen shows the
-- pupil's own register and the attendance comparison card, and both answered
-- 403: the pupil preset (S3-API-15) holds no attendance cell. The parent preset
-- has read attendance since the matrix was first written; a pupil with a login
-- reading their own marks is the same screen about the same child.
--
-- Permissions are rows, so the change is a cell: attendance R on the pupil
-- preset, in authz/default-matrix.json. Whose marks is not the cell's business.
-- It is the grant's row scope, {"own_record": true} (0051): the one student
-- whose login this is. The register route narrows to that student, and the
-- comparison route names a child, which the guard refuses unless it is the
-- pupil's own. The exam comparison needs exams_grading R, which 0066 already
-- gave. The comparison threshold is unchanged: a class figure appears only when
-- at least 5 other children the caller cannot read stand behind it (D40).
-- Reading only: marking attendance stays a teacher's W.
--
-- As 0066 and 0077 did, this writes the one cell exactly as authz:sync would,
-- so existing schools have it without waiting for a sync:
--   * only the preset pupil role, found by its key;
--   * ON CONFLICT DO NOTHING, so a school that already chose keeps its choice
--     (a school that does not want it removes the cell; only a later sync would
--     put it back);
--   * nothing else changes for anybody.

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'attendance', 'R'
  FROM role r
 WHERE r.key = 'pupil'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
