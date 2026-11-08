-- Three owner answers about the careers network, 2026-11-08. S4-API-54.
--
--   A take-down reaches the candidates. careers_application gains
--     posting_removed_at, which the take-down sets on every live application to
--     the posting, in the school's tenant and the same transaction. The
--     candidate cannot read a posting once it is off the board, so the copy on
--     the application is how My applications says so. The guard lets it move
--     once, from empty, by the school's tenant, and only while the posting is
--     taken down; nobody clears it.
--
--   Oversight has its own cell. careers_moderation (platform tenant): R reads
--     postings across schools and candidates' reports, A takes a posting down
--     and closes a report. Until now this sat on market_moderation, so whoever
--     moderated jobs also moderated the Learn marketplace. A preset role,
--     careers_operator, holds it at A.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds one nullable column to careers_application and replaces its guard.
--     No row changes.
--   * Adds careers_moderation to the platform tenant's modules, creates the
--     Careers operator role with its cell, and grants that role to everybody
--     who reaches market_moderation through a live grant today, so nobody
--     loses the oversight screen the morning this lands. The platform then
--     takes it off whoever should not have it. Audited per person.
--   * market_moderation itself is left as it is: it still decides the Learn
--     marketplace's reports.

-- ---------------------------------------------------- a take-down reaches them

ALTER TABLE careers_application ADD COLUMN posting_removed_at timestamptz;

COMMENT ON COLUMN careers_application.posting_removed_at IS
  'When Campus OS took the posting down while this application was live. Set by the take-down, never cleared. S4-API-54.';

CREATE OR REPLACE FUNCTION careers_application_guard() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  caller uuid := app_current_tenant_id();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF caller IS NULL OR NEW.candidate_tenant_id IS DISTINCT FROM caller
       OR NOT EXISTS (SELECT 1 FROM tenant t WHERE t.id = caller AND t.kind = 'open') THEN
      RAISE EXCEPTION 'An application is filed from the open learning tenant.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM careers_posting p
       WHERE p.id = NEW.posting_id AND p.tenant_id = NEW.tenant_id AND p.branch_id = NEW.branch_id
         AND p.status = 'published' AND (p.closes_at IS NULL OR p.closes_at > now())
    ) THEN
      RAISE EXCEPTION 'That posting is not open.' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status <> 'submitted' THEN
      RAISE EXCEPTION 'An application starts as submitted.' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.posting_removed_at IS NOT NULL THEN
      RAISE EXCEPTION 'An application starts on a posting that is up.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF (to_jsonb(NEW) - ARRAY['status', 'status_note', 'interview_at', 'updated_at', 'posting_removed_at'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'status_note', 'interview_at', 'updated_at', 'posting_removed_at']) THEN
    RAISE EXCEPTION 'What an applicant sent does not change.' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.posting_removed_at IS DISTINCT FROM OLD.posting_removed_at THEN
    IF OLD.posting_removed_at IS NOT NULL OR caller IS DISTINCT FROM OLD.tenant_id
       OR NOT EXISTS (SELECT 1 FROM careers_posting p WHERE p.id = OLD.posting_id AND p.status = 'taken_down') THEN
      RAISE EXCEPTION 'Only a take-down marks an application''s posting as removed.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('hired', 'withdrawn') THEN
      RAISE EXCEPTION 'A % application does not move.', OLD.status USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'submitted' THEN
      RAISE EXCEPTION 'An application does not go back to submitted.' USING ERRCODE = 'check_violation';
    END IF;
    IF caller = OLD.candidate_tenant_id THEN
      IF NEW.status <> 'withdrawn' OR OLD.status NOT IN ('submitted', 'viewed', 'shortlisted', 'interview') THEN
        RAISE EXCEPTION 'A candidate can only withdraw an application still in progress.'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSIF caller = OLD.tenant_id THEN
      IF NEW.status = 'withdrawn' THEN
        RAISE EXCEPTION 'Only the candidate withdraws an application.'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSE
      RAISE EXCEPTION 'Not permitted.' USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF caller = OLD.candidate_tenant_id THEN
    -- A candidate's only verb is the withdrawal above.
    IF NEW.status_note IS DISTINCT FROM OLD.status_note OR NEW.interview_at IS DISTINCT FROM OLD.interview_at THEN
      RAISE EXCEPTION 'Not permitted.' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION careers_application_guard() FROM PUBLIC;

-- ------------------------------------------------------- its own cell and role

UPDATE tenant
   SET modules_enabled = modules_enabled || '["careers_moderation"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'careers_moderation';

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_grant      NO FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_event     NO FORCE ROW LEVEL SECURITY;

INSERT INTO role (tenant_id, key, name, is_system)
SELECT t.id, 'careers_operator', 'Careers operator', true
  FROM tenant t
 WHERE t.kind = 'platform'
ON CONFLICT (tenant_id, key) DO NOTHING;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'careers_moderation', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'careers_operator'
ON CONFLICT (role_id, module) DO NOTHING;

-- Whoever opens oversight today keeps it: a live grant on any platform role
-- that holds market_moderation.
CREATE TEMPORARY TABLE careers_grant (tenant_id uuid, user_id uuid) ON COMMIT DROP;
WITH reached AS (
  SELECT DISTINCT ON (g.tenant_id, g.user_id) g.tenant_id, g.user_id, g.valid_until
    FROM role_grant g
    JOIN tenant t ON t.id = g.tenant_id AND t.kind = 'platform'
    JOIN role_permission p ON p.role_id = g.role_id AND p.module = 'market_moderation'
   WHERE g.branch_id IS NULL
     AND (g.valid_until IS NULL OR g.valid_until > now())
   ORDER BY g.tenant_id, g.user_id, g.valid_until DESC NULLS FIRST
), granted AS (
  INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, valid_until)
  SELECT x.tenant_id, x.user_id, c.id, NULL, x.valid_until
    FROM reached x
    JOIN role c ON c.tenant_id = x.tenant_id AND c.key = 'careers_operator'
  ON CONFLICT DO NOTHING
  RETURNING tenant_id, user_id
)
INSERT INTO careers_grant SELECT tenant_id, user_id FROM granted;

INSERT INTO audit_event (tenant_id, actor_kind, actor_label, action, entity_type, entity_id, summary, after)
SELECT g.tenant_id, 'system', 'Migration 0270 (S4-API-54)', 'role_grant.created', 'user', g.user_id,
       'Careers operator granted, because this person reached careers oversight through market_moderation when it moved to careers_moderation',
       jsonb_build_object('role', 'careers_operator')
  FROM careers_grant g;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE role_grant      FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_event     FORCE ROW LEVEL SECURITY;
