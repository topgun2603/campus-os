-- Only adults sign up: remove the under-18 self sign-up. S4-API-23.
--
-- ADR-0020 section 4, as amended on 2026-10-28 (META-73): "always parent only
-- signup for children". A child never signs up and has no sign-up path; a
-- parent adds their children inside their own account (the family flow) and
-- buys for them. 0164 and 0165 built the reversed flow and are applied, so
-- they are not edited; this file takes it back out.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Deletes every account still holding open_minor or open_minor_pending,
--     as the old decline-or-expiry purge did: the account, its grants and
--     sessions (they cascade from it), and its consent request and codes.
--     One audit stub per account stays, naming no phone and no name.
--   * Drops the open_minor and open_minor_pending presets and their cells.
--   * Drops open_minor_consent_code and open_minor_consent_request. They held
--     a child's phone, a parent's phone and a year of birth, and nothing will
--     ever write them again.
--
-- WHAT IT KEEPS:
--
--   * The five open modules and the open_adult preset from 0165: every open
--     learning route still names a cell, and every adult holds open_adult.
--   * open_minor_consent and the minor_self_signup consent text. They are the
--     evidence that whatever was processed while a consent stood was processed
--     with it, and that record outlives the flow (as 0164 said of the
--     account). The application may read them and may no longer write them.

ALTER TABLE app_user        NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_grant      NO FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_event     NO FORCE ROW LEVEL SECURITY;
ALTER TABLE open_minor_consent_request NO FORCE ROW LEVEL SECURITY;

-- ------------------------------------------------------- the minor accounts

CREATE TEMPORARY TABLE minor_account ON COMMIT DROP AS
SELECT DISTINCT u.tenant_id, u.id AS user_id, q.id AS request_id,
       coalesce(q.branch_id, b.id) AS branch_id
  FROM app_user u
  JOIN role_grant g ON g.user_id = u.id
  JOIN role r ON r.id = g.role_id AND r.key IN ('open_minor', 'open_minor_pending') AND r.is_system
  JOIN tenant t ON t.id = u.tenant_id AND t.kind = 'open'
  LEFT JOIN open_minor_consent_request q ON q.learner_user_id = u.id
  LEFT JOIN branch b ON b.tenant_id = u.tenant_id AND b.code = 'OPEN';

INSERT INTO audit_event (tenant_id, branch_id, actor_kind, actor_label, action,
                         entity_type, entity_id, summary, after)
SELECT m.tenant_id, m.branch_id, 'system', 'Migration 0180 (S4-API-23)',
       'open_minor_consent.purged', 'app_user', m.user_id,
       'Under-18 self sign-up removed (ADR-0020 as amended, META-73); the learner''s account was deleted',
       jsonb_build_object('outcome', 'flow_removed', 'learnerUserId', m.user_id, 'requestId', m.request_id)
  FROM minor_account m;

-- The request cascades from the account, and its codes from the request.
DELETE FROM app_user u USING minor_account m WHERE u.id = m.user_id;

-- -------------------------------------------------------------- the presets

-- The accounts' grants went with them; this catches any other, so that no
-- grant points at a role about to be deleted.
DELETE FROM role_grant g USING role r
 WHERE g.role_id = r.id AND r.key IN ('open_minor', 'open_minor_pending') AND r.is_system;

DELETE FROM role_permission p USING role r
 WHERE p.role_id = r.id AND r.key IN ('open_minor', 'open_minor_pending') AND r.is_system;

DELETE FROM role
 WHERE key IN ('open_minor', 'open_minor_pending') AND is_system
   AND tenant_id IN (SELECT id FROM tenant WHERE kind = 'open');

ALTER TABLE app_user        FORCE ROW LEVEL SECURITY;
ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE role_grant      FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_event     FORCE ROW LEVEL SECURITY;

-- ------------------------------------------------------ the ask and its codes

DROP TABLE open_minor_consent_code;
DROP TABLE open_minor_consent_request;

-- ------------------------------------------------------------- the evidence

REVOKE INSERT, UPDATE ON open_minor_consent FROM campus_os_app;

COMMENT ON TABLE open_minor_consent IS
  'Verifiable parental consent for a self-signed-up minor (DPDP s.9), from the flow 0164 built and 0180 removed (ADR-0020 as amended, META-73). Kept as evidence: read-only to the application, never deleted.';
