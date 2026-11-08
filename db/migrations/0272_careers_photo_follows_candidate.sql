-- A candidate's photo is live on their applications, 2026-11-08. S4-API-57.
--
--   Owner: an uploaded photo did not show in the school's view. It had been
--   added after the application was sent, and 0271 copied the photo only at
--   the moment of applying. A photo is not a document a school relies on as
--   sent, it is the candidate's face: the school sees the one the candidate
--   has now, and a photo the candidate removes leaves every school's view.
--
--   The API writes the candidate's photo onto all their applications in the
--   same transaction as the profile. The guard lets photo_key and photo_type
--   change only from the candidate's own tenant, and only to an object under
--   that tenant's prefix, so a school can neither change a face nor point one
--   at another file.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Replaces careers_application_guard.
--   * Copies each candidate's current photo onto their applications, with the
--     guard's trigger off for that one statement. Production has no photos
--     yet; nothing else changes.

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

  IF (to_jsonb(NEW) - ARRAY['status', 'status_note', 'interview_at', 'updated_at', 'posting_removed_at', 'photo_key', 'photo_type'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'status_note', 'interview_at', 'updated_at', 'posting_removed_at', 'photo_key', 'photo_type']) THEN
    RAISE EXCEPTION 'What an applicant sent does not change.' USING ERRCODE = 'check_violation';
  END IF;

  -- The photo is the candidate's own: only their tenant changes it, and only
  -- to an object in their own prefix of the store, or to none.
  IF NEW.photo_key IS DISTINCT FROM OLD.photo_key OR NEW.photo_type IS DISTINCT FROM OLD.photo_type THEN
    IF caller IS DISTINCT FROM OLD.candidate_tenant_id
       OR (NEW.photo_key IS NOT NULL AND split_part(NEW.photo_key, '/', 1) <> OLD.candidate_tenant_id::text) THEN
      RAISE EXCEPTION 'Only the candidate changes their photo.' USING ERRCODE = 'insufficient_privilege';
    END IF;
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

ALTER TABLE careers_application DISABLE TRIGGER careers_application_guarded;

UPDATE careers_application a
   SET photo_key = c.photo_key, photo_type = c.photo_type
  FROM careers_candidate c
 WHERE c.id = a.candidate_id
   AND c.tenant_id = a.candidate_tenant_id
   AND (a.photo_key IS DISTINCT FROM c.photo_key OR a.photo_type IS DISTINCT FROM c.photo_type);

ALTER TABLE careers_application ENABLE TRIGGER careers_application_guarded;

COMMENT ON COLUMN careers_application.photo_key IS
  'The candidate''s current photograph, kept in step with their profile by the API. Read by the school through the application. S4-API-57.';
